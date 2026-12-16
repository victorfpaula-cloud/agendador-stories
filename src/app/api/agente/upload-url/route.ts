import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { validarChave } from "@/lib/agente/chaves";
import { ErroDeUso } from "@/lib/agente/consultas";
import { enviarMidiaPorUrl } from "@/lib/agente/midia";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Guarda no Storage uma foto/vídeo que está num link https público e devolve
// {url, path, mediaType} para usar em posts e Stories. Só chave "total".
export async function POST(req: Request) {
  const chave = await validarChave(req);
  if (!chave.ok) return chave.resposta;
  if (chave.escopo !== "total") return NextResponse.json({ erro: "Esta chave é só de leitura." }, { status: 403 });
  const corpo = await req.json().catch(() => null);
  const admin = createAdminClient();
  try {
    const r = await enviarMidiaPorUrl(admin, { url: String(corpo?.url ?? ""), bucket: String(corpo?.bucket ?? ""), pasta: String(corpo?.pasta ?? "") });
    await admin.from("agent_api_log").insert({ key_id: chave.id, chave_nome: chave.nome, metodo: "POST", caminho: "/api/agente/upload-url" });
    return NextResponse.json(r);
  } catch (e) {
    if (e instanceof ErroDeUso) return NextResponse.json({ erro: e.message }, { status: 400 });
    return NextResponse.json({ erro: "Não consegui guardar o arquivo." }, { status: 500 });
  }
}
