import { NextResponse } from "next/server";
import { validarChave } from "@/lib/agente/chaves";
import { executarFerramenta } from "@/lib/agente/executar";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Qualquer ferramenta do MCP também por HTTP simples: POST com os argumentos no
// corpo. Mesmas regras, mesma chave.
export async function POST(req: Request, props: { params: Promise<{ nome: string }> }) {
  const params = await props.params;
  const chave = await validarChave(req);
  if (!chave.ok) return chave.resposta;
  const args = await req.json().catch(() => ({}));
  const r = await executarFerramenta(params.nome, args, {
    escopo: chave.escopo,
    origem: new URL(req.url).origin,
    auth: req.headers.get("authorization") ?? `Bearer ${req.headers.get("x-api-key") ?? ""}`,
    chaveId: chave.id,
    chaveNome: chave.nome,
  });
  if (!r) return NextResponse.json({ erro: "Ferramenta desconhecida." }, { status: 404 });
  return NextResponse.json(r.ok ? r.dados : { erro: r.dados }, { status: r.ok ? 200 : 400, headers: { "Cache-Control": "no-store" } });
}
