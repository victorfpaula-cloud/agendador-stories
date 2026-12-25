import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

// Revoga uma chave (ela para de funcionar na hora). Protegida pela sessão do app.
export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) return NextResponse.json({ erro: "Chave inválida." }, { status: 400 });
  const { error } = await createAdminClient().from("agent_api_keys").update({ revogada_em: new Date().toISOString() }).eq("id", params.id).is("revogada_em", null);
  if (error) return NextResponse.json({ erro: "Não consegui revogar a chave." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
