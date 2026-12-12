// Junta classes do Tailwind ignorando valores vazios: cx("a", cond && "b").
export function cx(...partes: (string | false | null | undefined)[]): string {
  return partes.filter(Boolean).join(" ");
}
