import type { createAdminClient } from "@/lib/supabase/admin";
import { ErroDeUso, ehId } from "./consultas";

// Deixa o agente usar o NOME ou o @ da conta no lugar do id, em qualquer
// ferramenta. Nome que serve para mais de uma conta é recusado, nunca adivinhado.
type Admin = ReturnType<typeof createAdminClient>;
type Conta = { id: string; name: string; ig_username: string | null };

const limpar = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/^@/, "").replace(/\s+/g, " ").trim();

function achar(contas: Conta[], texto: string): string {
  const alvo = limpar(texto);
  const iguais = contas.filter((c) => limpar(c.name) === alvo || (c.ig_username && limpar(c.ig_username) === alvo));
  const servem = iguais.length > 0 ? iguais : alvo.length >= 3 ? contas.filter((c) => limpar(c.name).includes(alvo) || limpar(c.ig_username ?? "").includes(alvo)) : [];
  if (servem.length === 1) return servem[0].id;
  const nomes = (servem.length > 1 ? servem : contas).map((c) => c.name.trim()).join(", ");
  throw new ErroDeUso(servem.length > 1 ? `"${texto}" serve para mais de uma conta: ${nomes}. Use o nome completo ou o id.` : `Não achei a conta "${texto}". Contas: ${nomes}.`);
}

export async function resolverContas(admin: Admin, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const lista = Array.isArray(args.conta_ids) ? args.conta_ids : typeof args.conta_ids === "string" ? [args.conta_ids] : null;
  const falta = (v: unknown) => typeof v === "string" && v.trim() !== "" && !ehId(v.trim());
  if (!falta(args.conta_id) && !(lista ?? []).some(falta)) return lista ? { ...args, conta_ids: lista } : args;
  const { data, error } = await admin.from("accounts").select("id, name, ig_username");
  if (error) throw new ErroDeUso("Não consegui ler as contas agora. Tente de novo.");
  const contas = (data ?? []) as Conta[];
  const id = (v: unknown) => (falta(v) ? achar(contas, String(v)) : v);
  return { ...args, ...(args.conta_id !== undefined ? { conta_id: id(args.conta_id) } : {}), ...(lista ? { conta_ids: Array.from(new Set(lista.map(id))) } : {}) };
}
