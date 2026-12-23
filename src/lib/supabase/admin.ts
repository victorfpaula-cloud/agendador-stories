import { createClient } from "@supabase/supabase-js";

// De vez em quando o Supabase recusa uma chamada com 401 "JWT issued at
// future" (relógio dos servidores deles dessincronizado por instantes; visto
// em 22/12/2026, derrubando uma rodada inteira de um motor). A recusa vem
// antes de executar qualquer coisa, então repetir é seguro até em gravação.
const ESPERAS_MS = [700, 1500];

const fetchDoServidor: typeof fetch = async (input, init) => {
  for (let i = 0; ; i++) {
    const res = await fetch(input, { ...init, cache: "no-store" });
    if (res.status !== 401 || i >= ESPERAS_MS.length) return res;
    const texto = await res.clone().text().catch(() => "");
    if (!/issued at future/i.test(texto)) return res;
    await new Promise((r) => setTimeout(r, ESPERAS_MS[i]));
  }
};

/**
 * Cliente com a service role key — acesso total ao banco e ao storage,
 * ignorando RLS. Só pode ser usado em código que roda no servidor
 * (Route Handlers, Server Components, Server Actions). NUNCA importar
 * este arquivo em um componente marcado "use client".
 */
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    throw new Error(
      "Faltam variáveis de ambiente do Supabase (NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY)."
    );
  }

  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    // Força toda consulta feita por esse cliente a nunca ser guardada em
    // cache pelo Next.js — sem isso, algumas rotas podem devolver uma
    // resposta antiga guardada em cache em vez de consultar o banco de
    // verdade, o que já causou pelo menos um horário "sumir" da tela mesmo
    // estando salvo certinho no banco.
    global: {
      fetch: fetchDoServidor,
    },
  });
}
