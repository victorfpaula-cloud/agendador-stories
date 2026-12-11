// Colaboradores (collab) de um post de feed: até 3 @ de contas do Instagram
// convidadas na hora de publicar (campo `collaborators` da API de publicação
// da Meta — vale pra foto, Reels e carrossel; Stories não tem). Usado tanto
// pela tela (pra avisar na hora) quanto pelo servidor (que não confia na tela).
export const MAX_COLABORADORES = 3;

// Nome de usuário do Instagram: letras, números, ponto e sublinhado, até 30.
const USUARIO_VALIDO = /^[a-z0-9._]{1,30}$/;

export function normalizarColaboradores(valor: unknown): { lista: string[]; erro?: string } {
  let brutos: string[] = [];
  if (Array.isArray(valor)) {
    brutos = valor.map((v) => String(v ?? ""));
  } else if (typeof valor === "string") {
    // Aceita "@maria, @joao" ou um por linha/espaço.
    brutos = valor.split(/[\s,;]+/);
  }

  const lista: string[] = [];
  for (const bruto of brutos) {
    const usuario = bruto.trim().replace(/^@+/, "").toLowerCase();
    if (!usuario) continue;
    if (!USUARIO_VALIDO.test(usuario)) {
      return { lista: [], erro: `"@${usuario}" não parece um usuário do Instagram (use só letras, números, ponto e sublinhado).` };
    }
    if (!lista.includes(usuario)) lista.push(usuario);
  }

  if (lista.length > MAX_COLABORADORES) {
    return { lista: [], erro: `Dá pra convidar no máximo ${MAX_COLABORADORES} colaboradores por publicação.` };
  }
  return { lista };
}
