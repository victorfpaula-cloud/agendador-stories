// Período de validade (opcional) de uma categoria do Story Engine. Datas
// AAAA-MM-DD de São Paulo, inclusivas; vazio = sem limite daquele lado.
export type Periodo = { valida_de?: string | null; valida_ate?: string | null };

export function valeNoDia(p: Periodo, dia: string): boolean {
  if (p.valida_de && dia < p.valida_de) return false;
  if (p.valida_ate && dia > p.valida_ate) return false;
  return true;
}

// undefined = não mexer; null = tirar o limite; "invalida" = data errada.
export function lerDataOpcional(valor: unknown): string | null | undefined | "invalida" {
  if (valor === undefined) return undefined;
  if (valor === null || valor === "") return null;
  if (typeof valor !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return "invalida";
  const d = new Date(`${valor}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === valor ? valor : "invalida";
}

// Lê validaDe/validaAte do corpo de uma requisição e monta o que gravar.
export function lerPeriodo(body: unknown): { patch: Record<string, string | null>; erro: string | null } {
  const b = (body ?? {}) as { validaDe?: unknown; validaAte?: unknown };
  const de = lerDataOpcional(b.validaDe);
  const ate = lerDataOpcional(b.validaAte);
  if (de === "invalida" || ate === "invalida") return { patch: {}, erro: "Data inválida (use AAAA-MM-DD)." };
  if (de && ate && de > ate) return { patch: {}, erro: "A data de início precisa ser antes da data de fim." };
  const patch: Record<string, string | null> = {};
  if (de !== undefined) patch.valida_de = de;
  if (ate !== undefined) patch.valida_ate = ate;
  return { patch, erro: null };
}
