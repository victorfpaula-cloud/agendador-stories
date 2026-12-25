// Endereço da miniatura de uma arte (servida por /api/miniatura, atrás do login).
// `versao` é qualquer texto que muda quando a arte muda (o caminho do arquivo, por
// exemplo): com ela no endereço, o aparelho pode guardar a imagem por 1 ano e nunca
// mostrar a arte velha. No feed não precisa: trocar a mídia cria um id novo.
export type TipoMiniatura = "semana" | "arte" | "engine" | "unico" | "feed" | "clima";

function resumo(texto: string): string {
  let h = 2166136261;
  for (let i = 0; i < texto.length; i++) h = Math.imul(h ^ texto.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

export function urlMiniatura(tipo: TipoMiniatura, id: string, versao?: string | null): string {
  return `/api/miniatura/${tipo}/${id}?v=${resumo(versao ?? "")}`;
}
