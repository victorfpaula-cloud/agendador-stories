import { normalizarColaboradores } from "@/lib/colaboradores";
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { explicarErro } from "@/lib/explicarErro";
import { COLUNAS_DO_POST } from "@/lib/feed";
import { ajustarMidias, apagarArquivosSemUso, erroDasMidias, tipoDoPost, type MidiaEnviada } from "@/lib/feedMidias";
import { erroDaLegenda } from "@/lib/legenda";
import type { FeedPostMedia, MediaType } from "@/types/database";

export const maxDuration = 60; // cortar as fotos de um carrossel pode demorar

type Atual = {
  id: string;
  status: string;
  media_type: string;
  feed_post_media: { id: string; media_url: string | null; media_path: string | null; media_type: MediaType }[];
  feed_post_accounts: { account_id: string; status: string; error_message: string | null }[];
};

// Edita uma publicação agendada ou com erro (que volta para a fila): legenda, horário,
// contas, colaboradores e, se vier `media`, as mídias. Depois que o motor começou a
// publicar, não mexe mais. Tudo é gravado de uma vez (supabase/feed-editar-post.sql).
//
// `media` é a lista completa na ordem final: { id } mantém uma que já está no post e
// { url, path, mediaType, thumbnailDataUrl } acrescenta uma nova. Sem `media`, as
// mídias ficam como estão.
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const admin = createAdminClient();
  const body = await req.json().catch(() => null);
  const recusar = (erro: string, status: number, extra = {}) => NextResponse.json({ erro, ...extra }, { status });

  const { data, error: erroBusca } = await admin
    .from("feed_posts")
    .select("id, status, media_type, feed_post_media(id, media_url, media_path, media_type), feed_post_accounts(account_id, status, error_message)")
    .eq("id", params.id)
    .maybeSingle();
  if (erroBusca || !data) return recusar("Publicação não encontrada.", 404);
  const post = data as unknown as Atual;
  if (post.status !== "pending" && post.status !== "error") {
    return recusar("Só dá pra editar publicações que ainda não começaram a publicar.", 400);
  }

  const caption = String(body?.caption ?? "");
  const erroLegenda = erroDaLegenda(caption);
  if (erroLegenda) return recusar(erroLegenda, 400);
  const { lista: colaboradores, erro: erroColab } = normalizarColaboradores(body?.colaboradores);
  if (erroColab) return recusar(erroColab, 400);

  const publicarAgora = body?.publicarAgora === true;
  const scheduledAt = publicarAgora ? new Date().toISOString() : String(body?.scheduledAt ?? "");
  const accountIds: string[] = Array.isArray(body?.accountIds)
    ? Array.from(new Set<string>(body.accountIds.filter((x: unknown) => typeof x === "string" && x)))
    : [];
  if (accountIds.length === 0) return recusar("Escolha ao menos uma conta.", 400);
  if (!scheduledAt || Number.isNaN(Date.parse(scheduledAt))) return recusar("Escolha uma data e horário válidos.", 400);
  if (!publicarAgora && new Date(scheduledAt).getTime() <= Date.now()) {
    return recusar("A data/horário do agendamento precisa ser no futuro.", 400);
  }

  const { data: contasEncontradas } = await admin.from("accounts").select("id").in("id", accountIds);
  if (!contasEncontradas || contasEncontradas.length !== accountIds.length) {
    return recusar("Uma ou mais contas selecionadas não foram encontradas.", 404);
  }

  // Parou no meio: pode já estar no Instagram. Só volta para a fila com confirmação.
  const podeTerSaido = post.feed_post_accounts.some(
    (c) => c.status !== "success" && accountIds.includes(c.account_id) && explicarErro(c.error_message)?.motivo === "travou_no_meio"
  );
  if (podeTerSaido && body?.confirmar !== true) {
    return recusar("Essa publicação parou no meio e pode ter saído. Confira no Instagram e confirme que quer publicar de novo.", 409, { precisaConfirmar: true });
  }

  // ---- Mídias
  const guardadas = post.feed_post_media;
  let midias: MidiaEnviada[] | null = null;
  if (body?.media !== undefined) {
    const pedidas: MidiaEnviada[] = (Array.isArray(body.media) ? body.media : []).map((m: MidiaEnviada | null) => ({ ...m }));
    const erroMidias = erroDasMidias(pedidas);
    if (erroMidias) return recusar(erroMidias, 400);
    const ids = pedidas.flatMap((m) => (m.id ? [m.id] : []));
    if (new Set(ids).size !== ids.length) return recusar("A mesma foto apareceu duas vezes na lista.", 400);
    midias = pedidas.map((m) => {
      if (!m.id) return m;
      const g = guardadas.find((x) => x.id === m.id);
      return { id: m.id, url: g?.media_url ?? undefined, path: g?.media_path ?? undefined, mediaType: g?.media_type };
    });
    if (midias.some((m) => m.id && !m.mediaType)) return recusar("Uma das mídias não é desta publicação.", 400);
  }
  const semArquivo = midias ? midias.some((m) => !m.url || !m.path) : post.status === "error" && (guardadas.length === 0 || guardadas.some((m) => !m.media_url));
  if (semArquivo) return recusar("O arquivo desta publicação não está mais guardado. Escolha outra foto ou vídeo.", 409);

  let ajuste = { antigos: [] as string[], novos: [] as string[] };
  let tipo: string | null = null;
  if (midias) {
    tipo = tipoDoPost(midias);
    // Num carrossel que continua carrossel, as fotos que ficaram já foram cortadas.
    const jaCortadas = tipo === "CAROUSEL" && post.media_type === "CAROUSEL";
    ajuste = await ajustarMidias(admin, jaCortadas ? midias.filter((m) => !m.id) : midias, tipo === "CAROUSEL");
  }

  const { data: resultado, error: erroGravar } = await admin.rpc("editar_post_do_feed", {
    p_post_id: params.id,
    p_caption: caption,
    p_scheduled_at: publicarAgora ? new Date().toISOString() : scheduledAt,
    p_colaboradores: colaboradores,
    p_contas: accountIds,
    p_midias:
      midias?.map((m) =>
        m.id
          ? { id: m.id, media_url: m.url, media_path: m.path }
          : { media_url: m.url, media_path: m.path, media_type: m.mediaType, thumbnail_data_url: m.thumbnailDataUrl ?? null }
      ) ?? null,
    p_media_type: tipo,
  });
  if (erroGravar || resultado !== "ok") {
    await apagarArquivosSemUso(admin, ajuste.novos);
    if (erroGravar) return recusar(erroGravar.message, 500);
    if (resultado === "nao_existe") return recusar("Publicação não encontrada.", 404);
    return recusar("Essa publicação começou a sair agora. Atualize a página para ver como ficou.", 409);
  }

  // Gravado: só agora saem os arquivos que ninguém mais usa.
  if (midias) await apagarArquivosSemUso(admin, [...guardadas.map((m) => m.media_path), ...ajuste.antigos]);

  const { data: postCompleto, error: erroFetch } = await admin.from("feed_posts").select(COLUNAS_DO_POST).eq("id", params.id).single();
  if (erroFetch || !postCompleto) return recusar("Publicação salva, mas houve erro ao carregar os detalhes.", 500);
  return NextResponse.json({ post: postCompleto });
}

// Excluir é permitido em qualquer status: é só um registro no nosso banco,
// não desfaz nada que já tenha ido ao ar no Instagram (a tela já avisa isso
// quando o post já foi publicado).
export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const admin = createAdminClient();

  const { data: midias } = await admin
    .from("feed_post_media")
    .select("media_path")
    .eq("feed_post_id", params.id);

  const { error } = await admin.from("feed_posts").delete().eq("id", params.id);

  if (error) {
    return NextResponse.json({ erro: error.message }, { status: 500 });
  }

  // Limpa os arquivos do Storage também — best-effort, não falha a exclusão
  // se der algum problema aqui (o post já foi removido do banco de qualquer
  // jeito, o pior caso é um arquivo órfão no bucket).
  await apagarArquivosSemUso(admin, ((midias ?? []) as Pick<FeedPostMedia, "media_path">[]).map((m) => m.media_path));

  return NextResponse.json({ ok: true });
}
