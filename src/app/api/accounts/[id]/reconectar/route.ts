import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { atualizarAvatarDaConta } from "@/lib/avatarConta";
import { renovarConexao } from "@/lib/conexao";

// Renova o page_access_token de UMA conta de uma vez só, sem passar pela
// tela de escolher a Página: usa o INSTAGRAM_ACCESS_TOKEN atual (o mesmo do
// fluxo "Adicionar conta"), acha entre as Páginas que ele enxerga a que tem
// o mesmo page_id da conta e grava o token novo dela. Serve pra pegar
// permissão nova (ex: pages_manage_posts do cross-post) ou trocar um token
// vencido, sem mexer em mais nada da conta — inclusive sem despausar.
export async function POST(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const admin = createAdminClient();

  const { data: conta } = await admin.from("accounts").select("id, page_id, ig_user_id").eq("id", params.id).maybeSingle();
  if (!conta) {
    return NextResponse.json({ erro: "Conta não encontrada." }, { status: 404 });
  }

  const r = await renovarConexao(admin, conta);
  if (!r.ok) return NextResponse.json({ erro: r.erro }, { status: r.status });

  // Reconectou: aproveita pra renovar a foto de perfil guardada (best-effort).
  await atualizarAvatarDaConta(admin, { id: conta.id, ig_user_id: conta.ig_user_id, page_access_token: r.token });

  return NextResponse.json({ ok: true });
}
