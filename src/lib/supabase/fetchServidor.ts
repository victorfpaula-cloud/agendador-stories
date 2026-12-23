// De vez em quando o Supabase recusa uma chamada com 401 "JWT issued at
// future" (relógio dos servidores deles dessincronizado por instantes; visto
// em 22/12/2026, derrubando uma rodada inteira de um motor). A recusa vem
// antes de executar qualquer coisa, então repetir é seguro até em gravação.
const ESPERAS_MS = [700, 1500];

export const fetchDoServidor: typeof fetch = async (input, init) => {
  for (let i = 0; ; i++) {
    const res = await fetch(input, { ...init, cache: "no-store" });
    if (res.status !== 401 || i >= ESPERAS_MS.length) return res;
    const texto = await res.clone().text().catch(() => "");
    if (!/issued at future/i.test(texto)) return res;
    await new Promise((r) => setTimeout(r, ESPERAS_MS[i]));
  }
};
