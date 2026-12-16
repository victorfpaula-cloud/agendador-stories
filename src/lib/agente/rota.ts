import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { validarChave } from "./chaves";
import { ErroDeUso } from "./consultas";

// Casca comum das rotas de leitura para agentes: confere a chave, roda a
// consulta e devolve JSON (sem cache). Erros viram mensagens simples.
export async function responderLeitura(req: Request, consulta: (admin: ReturnType<typeof createAdminClient>) => Promise<unknown>) {
  const chave = await validarChave(req);
  if (!chave.ok) return chave.resposta;
  try {
    const dados = await consulta(createAdminClient());
    return NextResponse.json(dados, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof ErroDeUso) return NextResponse.json({ erro: e.message }, { status: 400 });
    return NextResponse.json({ erro: "Erro ao ler os dados." }, { status: 500 });
  }
}
