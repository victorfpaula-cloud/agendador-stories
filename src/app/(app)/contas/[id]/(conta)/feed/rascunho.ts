// Rascunho do Novo post: o que foi digitado fica guardado neste aparelho, por conta,
// até o post ser criado. As fotos não entram (são grandes demais para guardar aqui).
export type Rascunho = { legenda: string; colaboradores: string; contas: string[]; dataHora: string };

const chave = (contaId: string) => `sb-rascunho-feed-${contaId}`;

export function lerRascunho(contaId: string): Rascunho | null {
  try {
    const r = JSON.parse(localStorage.getItem(chave(contaId)) ?? "null");
    if (!r || typeof r !== "object") return null;
    const texto = (v: unknown) => (typeof v === "string" ? v : "");
    return {
      legenda: texto(r.legenda),
      colaboradores: texto(r.colaboradores),
      contas: Array.isArray(r.contas) ? r.contas.filter((c: unknown): c is string => typeof c === "string") : [],
      dataHora: texto(r.dataHora),
    };
  } catch {
    return null; // navegação privada ou dado estragado: segue sem rascunho
  }
}

export function guardarRascunho(contaId: string, rascunho: Rascunho | null) {
  try {
    if (rascunho) localStorage.setItem(chave(contaId), JSON.stringify(rascunho));
    else localStorage.removeItem(chave(contaId));
  } catch {
    // Sem espaço ou navegação privada: o post continua funcionando, só não guarda.
  }
}
