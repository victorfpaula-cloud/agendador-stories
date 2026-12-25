import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { agoraEmSaoPaulo } from "@/lib/days";
import { chaveDiaFechado, exigirDiasFechados } from "@/lib/diasFechados";
import { explicarErro } from "@/lib/explicarErro";
import { COLUNAS_DO_POST } from "@/lib/feed";

type Destino = { id: string; account_id: string; status: string; error_message: string | null; accounts: { name: string; is_active: boolean } | null };

const JA_ESTA: Record<string, string> = {
  pending: "Essa publicação já está na fila para sair.",
  publishing: "Essa publicação está saindo agora.",
  success: "Essa publicação já saiu.",
};

// "Tentar de novo" num post do Feed que deu erro: volta para a fila agora (sai em até
// 5 min), só nas contas em que ainda não saiu. `accountIds` limita a algumas contas.
// Se o post parou no meio, pode já estar no ar: aí só com `confirmar: true`.
// Post na fila também entra quando uma das contas está com erro (as outras já voltaram).
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const admin = createAdminClient();
  const body = await req.json().catch(() => null);
  const pedidas: string[] | null = Array.isArray(body?.accountIds) && body.accountIds.length > 0 ? body.accountIds : null;
  const recusar = (erro: string, status = 409, extra = {}) => NextResponse.json({ erro, ...extra }, { status });

  const { data, error } = await admin
    .from("feed_posts")
    .select("id, status, feed_post_media(media_url), feed_post_accounts(id, account_id, status, error_message, accounts(name, is_active))")
    .eq("id", params.id)
    .maybeSingle();
  if (error || !data) return recusar("Publicação não encontrada.", 404);
  const post = data as unknown as { status: string; feed_post_media: { media_url: string | null }[]; feed_post_accounts: Destino[] };
  const comErro = post.feed_post_accounts.some((c) => c.status === "error");
  if (post.status !== "error" && !(post.status === "pending" && comErro)) return recusar(JA_ESTA[post.status] ?? "Essa publicação não está com erro.");
  if (post.feed_post_media.length === 0 || post.feed_post_media.some((m) => !m.media_url)) {
    return recusar("O arquivo desta publicação não está mais guardado. Edite e escolha outra foto ou vídeo.");
  }

  const parou = (c: Destino) => (post.status === "error" ? c.status !== "success" : c.status === "error");
  const faltam = post.feed_post_accounts.filter((c) => parou(c) && (!pedidas || pedidas.includes(c.account_id)));
  if (faltam.length === 0) {
    return recusar(post.feed_post_accounts.length === 0 ? "Essa publicação não tem mais nenhuma conta." : "Essa publicação já saiu, ou já está na fila, nas contas escolhidas.");
  }

  // Conta pausada ou com o dia fechado falharia de novo: fica como está.
  const hoje = agoraEmSaoPaulo().dataISO;
  let fechados: Set<string>;
  try {
    fechados = await exigirDiasFechados(admin, [hoje]);
  } catch {
    return recusar("Não consegui conferir os dias fechados agora. Tente de novo.", 503);
  }
  const nome = (c: Destino) => c.accounts?.name.trim() ?? "Conta";
  const impedidas = faltam.flatMap((c) =>
    !c.accounts?.is_active
      ? [{ id: c.id, texto: `${nome(c)} está pausada` }]
      : fechados.has(chaveDiaFechado(c.account_id, hoje))
        ? [{ id: c.id, texto: `${nome(c)} está com o dia de hoje fechado` }]
        : []
  );
  const alvo = faltam.filter((c) => !impedidas.some((i) => i.id === c.id));
  const motivos = impedidas.map((i) => i.texto).join("; ");
  if (alvo.length === 0) return recusar(`Não dá para tentar agora: ${motivos}.`);

  if (body?.confirmar !== true && alvo.some((c) => explicarErro(c.error_message)?.motivo === "travou_no_meio")) {
    return recusar("Essa publicação parou no meio e pode ter saído. Confira no Instagram e confirme que quer publicar de novo.", 409, { precisaConfirmar: true });
  }

  const { data: resultado, error: erroGravar } = await admin.rpc("tentar_de_novo_no_feed", { p_post_id: params.id, p_destinos: alvo.map((c) => c.id) });
  if (erroGravar) return recusar(erroGravar.message, 500);
  if (resultado !== "ok") return recusar("Essa publicação mudou agora. Atualize a página para ver como ficou.");

  const { data: completo } = await admin.from("feed_posts").select(COLUNAS_DO_POST).eq("id", params.id).single();
  return NextResponse.json({ post: completo, aviso: motivos ? `Não vai sair em todas: ${motivos}.` : null });
}
