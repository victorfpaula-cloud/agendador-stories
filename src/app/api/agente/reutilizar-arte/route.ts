import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { validarChave } from "@/lib/agente/chaves";
import { ErroDeUso } from "@/lib/agente/consultas";
import { copiarArteParaStory } from "@/lib/agente/midia";

export const dynamic = "force-dynamic";

// Copia uma arte do Story Engine para um arquivo novo no Storage e devolve
// {url, path, mediaType} para usar em Datas especiais (campo media do
// POST /api/accounts/{id}/story-unico). Só chave "total".
export async function POST(req: Request) {
  const chave = await validarChave(req);
  if (!chave.ok) return chave.resposta;
  if (chave.escopo !== "total") return NextResponse.json({ erro: "Esta chave é só de leitura." }, { status: 403 });
  const corpo = await req.json().catch(() => null);
  const admin = createAdminClient();
  try {
    const r = await copiarArteParaStory(admin, String(corpo?.arte_id ?? ""), String(corpo?.conta_id ?? ""));
    await admin.from("agent_api_log").insert({ key_id: chave.id, chave_nome: chave.nome, metodo: "POST", caminho: "/api/agente/reutilizar-arte" });
    return NextResponse.json({ url: r.url, path: r.path, mediaType: r.mediaType, thumbnailDataUrl: r.thumbnailDataUrl });
  } catch (e) {
    if (e instanceof ErroDeUso) return NextResponse.json({ erro: e.message }, { status: 400 });
    return NextResponse.json({ erro: "Não consegui copiar a arte." }, { status: 500 });
  }
}
