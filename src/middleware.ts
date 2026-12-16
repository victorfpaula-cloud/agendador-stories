import { NextResponse, type NextRequest } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";

// Achado em 30/09/2026: antes, a lista abaixo era conferida com startsWith, e
// como toda rota começa com "/", o app inteiro ficava público (inclusive
// excluir conta e as rotas que usam a chave de administrador do banco).
// Agora "/" e "/login" valem só exatos. Tudo em /api/cron/ continua sem
// sessão porque quem chama é o pg_cron — e cada uma dessas rotas confere o
// x-cron-secret sozinha.
const PAGINAS_PUBLICAS = new Set(["/", "/login"]);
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

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (PAGINAS_PUBLICAS.has(pathname) || PREFIXOS_PUBLICOS.some((prefixo) => pathname.startsWith(prefixo))) {
    return NextResponse.next();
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
