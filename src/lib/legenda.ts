// Limites da legenda no Instagram, usados pela tela (contador) e pelo servidor.
// Acima de 2.200 caracteres a Meta recusa o post inteiro. Hashtag demais não
// bloqueia aqui: só avisa, porque o limite muda de conta para conta.
export const MAX_LEGENDA = 2200;
export const MAX_HASHTAGS = 30;

// Conta como a pessoa vê: um emoji é um caractere.
export const tamanhoDaLegenda = (texto: string) => Array.from(texto).length;

export const contarHashtags = (texto: string) => (texto.match(/#[^\s#.,;:!?()[\]{}"'“”]+/g) ?? []).length;

export function erroDaLegenda(texto: string): string | null {
  const tamanho = tamanhoDaLegenda(texto);
  if (tamanho <= MAX_LEGENDA) return null;
  return `A legenda tem ${tamanho.toLocaleString("pt-BR")} caracteres e o Instagram aceita até ${MAX_LEGENDA.toLocaleString("pt-BR")}. Encurte um pouco.`;
}
