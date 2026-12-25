import { NextResponse, type NextRequest } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { fetchDoServidor } from "@/lib/supabase/fetchServidor";

// Achado em 30/09/2026: antes, a lista abaixo era conferida com startsWith, e
// como toda rota começa com "/", o app inteiro ficava público (inclusive
// excluir conta e as rotas que usam a chave de administrador do banco).
// Agora "/" e "/login" valem só exatos. Tudo em /api/cron/ continua sem
// sessão porque quem chama é o pg_cron — e cada uma dessas rotas confere o
// x-cron-secret sozinha.
// /api/saude só responde "ok" ou "parado", para o vigia de fora (nada das contas).
const PAGINAS_PUBLICAS = new Set(["/", "/login", "/api/saude"]);
// /api/agente/ e /api/mcp: API de leitura para agentes de IA; cada rota confere a
// chave de acesso (Bearer sb_...) sozinha. São só leitura.
const PREFIXOS_PUBLICOS = ["/api/cron/", "/api/agente/", "/api/mcp"];

// O projeto do Supabase é compartilhado com outros apps (existe, por
// exemplo, um usuário revisor do ShoppingHub), então estar logado não basta
// — só entra quem está nessa lista. ADMIN_EMAILS (separado por vírgula) na
// Vercel troca a lista; sem ela vale o padrão abaixo.
function emailsPermitidos(): string[] {
  const lista = process.env.ADMIN_EMAILS ? process.env.ADMIN_EMAILS.split(",") : ["victorfpaula@gmail.com"];
  return lista.map((e) => e.trim().toLowerCase()).filter(Boolean);
}


// ---- Cache curto da conferência de login -----------------------------------
// getUser() é uma ida ao Supabase a cada tela. Depois de uma conferência
// bem-sucedida, guardamos um selo assinado (HMAC com uma chave que só o
// servidor tem) por 1 hora: durante esse tempo não precisa conferir de novo.
// O selo não vale sozinho — exige que o cookie de sessão do Supabase ainda
// exista (sair do app apaga esse cookie e invalida tudo na hora) e que o
// e-mail continue na lista de permitidos. Sem a chave, nada disso liga e o
// comportamento é o de sempre (conferir toda vez).
const SELO = "sb-selo";
const SELO_SEGUNDOS = 60 * 60;

async function assinar(texto: string): Promise<string | null> {
  const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!chave) return null;
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(chave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`selo:${texto}`));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function iguais(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

async function seloValido(req: NextRequest): Promise<boolean> {
  try {
    const bruto = req.cookies.get(SELO)?.value;
    if (!bruto) return false;
    // Só vale com a sessão do Supabase ainda presente (logout a apaga).
    if (!req.cookies.getAll().some((c) => /^sb-.+-auth-token/.test(c.name))) return false;
    const [email, expira, assinatura] = bruto.split("|");
    if (!email || !expira || !assinatura) return false;
    if (!(Number(expira) > Date.now())) return false;
    if (!emailsPermitidos().includes(email)) return false;
    const esperado = await assinar(`${email}|${expira}`);
    return !!esperado && iguais(esperado, assinatura);
  } catch {
    return false;
  }
}

// ---- Agentes de IA com chave de "controle total" ---------------------------
// Uma chave com escopo "total" faz o mesmo que o app faz (as mesmas rotas, com
// as mesmas validações). Ficam de fora: gerenciar chaves, login/conexão com o
// Meta e excluir conta. Cada ação de escrita entra no registro (agent_api_log).
const BLOQUEADAS = [/^\/api\/agentes(\/|$)/, /^\/api\/auth(\/|$)/, /^\/api\/accounts\/connect$/];
const EXCLUIR_CONTA = /^\/api\/accounts\/[^/]+$/;

async function sha256Hex(texto: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function negar(msg: string, status: number) {
  return NextResponse.json({ erro: msg }, { status, headers: { "Cache-Control": "no-store" } });
}

async function tratarChaveDeAgente(req: NextRequest, pathname: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const servico = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const chave = (req.headers.get("authorization") ?? "").slice(7).trim();
  if (!url || !servico || !/^sb_[0-9a-f]{48}$/.test(chave)) return negar("Chave de acesso inválida.", 401);

  const cab = { apikey: servico, Authorization: `Bearer ${servico}` };
  let linha: { id: string; nome: string; escopo: string } | undefined;
  try {
    const r = await fetchDoServidor(`${url}/rest/v1/agent_api_keys?select=id,nome,escopo&key_hash=eq.${await sha256Hex(chave)}&revogada_em=is.null&limit=1`, { headers: cab, cache: "no-store" });
    if (!r.ok) return negar("Não consegui conferir a chave agora. Tente de novo.", 503);
    linha = ((await r.json()) as { id: string; nome: string; escopo: string }[])[0];
  } catch {
    return negar("Não consegui conferir a chave agora.", 503);
  }
  if (!linha) return negar("Chave de acesso ausente, inválida ou revogada.", 401);
  if (linha.escopo !== "total") return negar("Esta chave é só de leitura. Crie uma chave de controle total em Mais > Acesso para agentes.", 403);

  const metodo = req.method.toUpperCase();
  if (BLOQUEADAS.some((r) => r.test(pathname)) || (metodo === "DELETE" && EXCLUIR_CONTA.test(pathname))) {
    return negar("Essa ação não está liberada para agentes (excluir conta, gerenciar chaves e conectar o Meta só pelo app).", 403);
  }

  if (metodo !== "GET" && metodo !== "HEAD") {
    try {
      await fetchDoServidor(`${url}/rest/v1/agent_api_log`, {
        method: "POST",
        headers: { ...cab, "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify({ key_id: linha.id, chave_nome: linha.nome, metodo, caminho: pathname }),
      });
    } catch {
      /* o registro é auxiliar: não derruba a ação */
    }
  }
  return NextResponse.next();
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (PAGINAS_PUBLICAS.has(pathname) || PREFIXOS_PUBLICOS.some((prefixo) => pathname.startsWith(prefixo))) {
    return NextResponse.next();
  }

  // Chave de agente (Bearer sb_...) nas rotas do app: só vale com escopo "total".
  if (pathname.startsWith("/api/") && /^bearer sb_/i.test(req.headers.get("authorization") ?? "")) {
    return tratarChaveDeAgente(req, pathname);
  }

  const res = NextResponse.next();

  // Selo ainda válido: pula a ida ao Supabase.
  if (await seloValido(req)) return res;

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get(name: string) {
          return req.cookies.get(name)?.value;
        },
        set(name: string, value: string, options: CookieOptions) {
          res.cookies.set({ name, value, ...options });
        },
        remove(name: string, options: CookieOptions) {
          res.cookies.set({ name, value: "", ...options });
        },
      },
    }
  );

  // getUser() confere o token de verdade com o Supabase; getSession() só lê o
  // cookie, que dá pra forjar.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const autorizado = !!user?.email && emailsPermitidos().includes(user.email.toLowerCase());

  if (!autorizado) {
    // Chamadas de API (fetch do navegador) precisam de uma resposta JSON com
    // status 401, não de um redirect pra página de login em HTML — senão o
    // app trava tentando interpretar HTML como JSON e nada é salvo.
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { erro: "Sessão expirada. Atualize a página e faça login de novo." },
        { status: user ? 403 : 401 }
      );
    }
    const loginUrl = new URL("/login", req.url);
    return NextResponse.redirect(loginUrl);
  }

  // Conferido de verdade: guarda o selo por 1 hora.
  const expira = Date.now() + SELO_SEGUNDOS * 1000;
  const email = user!.email!.toLowerCase();
  const assinatura = await assinar(`${email}|${expira}`);
  if (assinatura) {
    res.cookies.set({ name: SELO, value: `${email}|${expira}|${assinatura}`, maxAge: SELO_SEGUNDOS, path: "/", httpOnly: true, secure: true, sameSite: "lax" });
  }

  return res;
}

export const config = {
  // Ícone, apple-icon e o manifest do PWA (gerados pelo Next a partir de
  // src/app/icon.png, apple-icon.png e manifest.ts) precisam ser servidos
  // sem exigir sessão — são pedidos pelo navegador/sistema ao instalar o
  // app na tela de início, antes de qualquer login existir. Sem essa
  // exclusão, esse pedido caía no redirect pra /login e o ícone/splash não
  // aparecia.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|loading-icon.png|manifest.webmanifest).*)",
  ],
};
