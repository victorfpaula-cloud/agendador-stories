import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { gerarChave } from "@/lib/agente/chaves";

export const dynamic = "force-dynamic";

// Cria uma chave de acesso para agentes. Protegida pela sessão do app (middleware).
// O valor completo é devolvido UMA vez; no banco fica só o hash.
export async function POST(req: Request) {
  const corpo = await req.json().catch(() => null);
  const nome = typeof corpo?.nome === "string" ? corpo.nome.trim().slice(0, 60) : "";
  if (!nome) return NextResponse.json({ erro: "Dê um nome para a chave (ex.: Muse)." }, { status: 400 });

  const escopo = corpo?.escopo === "total" ? "total" : "leitura";
  const admin = createAdminClient();
  const { count } = await admin.from("agent_api_keys").select("id", { count: "exact", head: true }).is("revogada_em", null);
  if ((count ?? 0) >= 10) return NextResponse.json({ erro: "Limite de 10 chaves ativas. Revogue alguma antes." }, { status: 400 });

  const { chave, prefixo, hash } = gerarChave();
  const { data, error } = await admin.from("agent_api_keys").insert({ nome, prefixo, key_hash: hash, escopo }).select("id").single();
  if (error || !data) return NextResponse.json({ erro: "Não consegui criar a chave." }, { status: 500 });
  return NextResponse.json({ id: data.id, chave }, { headers: { "Cache-Control": "no-store" } });
}
