import type { User } from "@supabase/supabase-js";

// Sessão do login e verificação em duas etapas. Roda no middleware e também no navegador:
// nada daqui pode depender do Node nem ser segredo.

// Verificação em duas etapas: o autenticador já confirmado deste login, se houver.
export const autenticador = (user: Pick<User, "factors"> | null | undefined) =>
  user?.factors?.find((f) => f.factor_type === "totp" && f.status === "verified") ?? null;

// Rota para quem perdeu o autenticador: aceita quem já deu a senha e ainda deve o código.
export const ROTA_SEM_CODIGO = "/api/auth/sem-codigo";

export type Acesso = { sessao: string; email: string; comCodigo: boolean };

const deBase64Url = (s: string) =>
  new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));

// O que está escrito no token do Supabase. A assinatura NÃO é conferida: sozinho não prova
// nada, só serve para um token que o Supabase acabou de aceitar ou que o selo confirma.
export function lerToken(token: string | undefined): Acesso | null {
  try {
    const p = JSON.parse(deBase64Url(token!.split(".")[1])) as { session_id?: string; email?: string; aal?: string };
    return p.session_id && p.email ? { sessao: p.session_id, email: p.email.toLowerCase(), comCodigo: p.aal === "aal2" } : null;
  } catch {
    return null;
  }
}

// O mesmo, direto do cookie da sessão (que pode vir em pedaços .0, .1...), sem ir à rede.
export function lerCookieDeSessao(cookies: { name: string; value: string }[]): Acesso | null {
  try {
    const bruto = cookies
      .filter((c) => /^sb-.+-auth-token(\.\d+)?$/.test(c.name))
      .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }))
      .map((c) => c.value)
      .join("");
    const sessao = JSON.parse(bruto.startsWith("base64-") ? deBase64Url(bruto.slice(7)) : bruto) as { access_token?: string };
    return lerToken(sessao.access_token);
  } catch {
    return null;
  }
}
