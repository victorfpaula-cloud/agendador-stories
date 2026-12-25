import { normalizarColaboradores } from "@/lib/colaboradores";
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { COLUNAS_DO_POST } from "@/lib/feed";
import type { FeedPostMedia } from "@/types/database";

// Editar/excluir uma publicação agendada — rotas novas e isoladas, nada do
// motor de publicação nem do cron foi tocado.
//
// Editar só é permitido enquanto o post ainda está 'pending' (nenhuma
// tentativa de publicação feita ainda) — depois disso, mexer no conteúdo no
// meio do caminho criaria confusão sobre o que realmente foi publicado (ou
// publicado em qual conta). Não dá pra trocar a mídia por aqui, só legenda,
// data/horário e contas-alvo — trocar a mídia é escopo maior, fica pra uma
// próxima se precisar.
//
// Excluir é permitido em qualquer status: é só um registro no nosso banco,
// não desfaz nada que já tenha ido ao ar no Instagram (a tela já avisa isso
// quando o post já foi publicado).
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const admin = createAdminClient();
  const body = await req.json().catch(() => null);

  const { data: postAtual, error: erroBusca } = await admin
    .from("feed_posts")
    .select("id, status")
    .eq("id", params.id)
    .maybeSingle();

  if (erroBusca || !postAtual) {
    return NextResponse.json({ erro: "Publicação não encontrada." }, { status: 404 });
  }
  if (postAtual.status !== "pending") {
    return NextResponse.json(
      { erro: "Só dá pra editar publicações que ainda não começaram a publicar." },
      { status: 400 }
    );
  }

  const caption = String(body?.caption ?? "");
  const { lista: colaboradores, erro: erroColab } = normalizarColaboradores(body?.colaboradores);
  if (erroColab) {
    return NextResponse.json({ erro: erroColab }, { status: 400 });
  }
  const scheduledAt = String(body?.scheduledAt ?? "");
  const accountIds: string[] = Array.isArray(body?.accountIds)
    ? body.accountIds.filter((x: unknown) => typeof x === "string" && x)
    : [];

  if (accountIds.length === 0) {
    return NextResponse.json({ erro: "Escolha ao menos uma conta." }, { status: 400 });
  }
  if (!scheduledAt || Number.isNaN(Date.parse(scheduledAt))) {
    return NextResponse.json({ erro: "Escolha uma data e horário válidos." }, { status: 400 });
  }
  if (new Date(scheduledAt).getTime() <= Date.now()) {
    return NextResponse.json({ erro: "A data/horário do agendamento precisa ser no futuro." }, { status: 400 });
  }

  const { data: contasEncontradas } = await admin.from("accounts").select("id").in("id", accountIds);
  if (!contasEncontradas || contasEncontradas.length !== accountIds.length) {
    return NextResponse.json({ erro: "Uma ou mais contas selecionadas não foram encontradas." }, { status: 404 });
  }

  // Só grava se o post ainda estiver esperando: se o motor começou a publicar
  // enquanto a edição estava aberta, nada é gravado.
  const { data: salvo, error: erroUpdate } = await admin
    .from("feed_posts")
    .update({ caption, scheduled_at: scheduledAt, colaboradores })
    .eq("id", params.id)
    .eq("status", "pending")
    .select("id");

  if (erroUpdate) {
    return NextResponse.json({ erro: erroUpdate.message }, { status: 500 });
  }
  if (!salvo || salvo.length === 0) {
    return NextResponse.json({ erro: "Essa publicação começou a sair agora. Atualize a página para ver como ficou." }, { status: 409 });
  }

  const erroContas = await ajustarContas(admin, params.id, Array.from(new Set(accountIds)));
  if (erroContas) {
    return NextResponse.json({ erro: erroContas }, { status: 500 });
  }

  const { data: postCompleto, error: erroFetch } = await admin
    .from("feed_posts")
    .select(COLUNAS_DO_POST)
    .eq("id", params.id)
    .single();

  if (erroFetch || !postCompleto) {
    return NextResponse.json(
      { erro: "Publicação salva, mas houve erro ao carregar os detalhes." },
      { status: 500 }
    );
  }

  return NextResponse.json({ post: postCompleto });
}

// Acerta as contas de destino. Conta em que o post JÁ SAIU fica intocada: apagar e
// criar de novo faria o motor publicar outra vez nela. As que ainda não saíram
// voltam ao zero (sem o erro nem as tentativas de antes). Devolve o erro, se houver.
async function ajustarContas(admin: ReturnType<typeof createAdminClient>, postId: string, escolhidas: string[]): Promise<string | null> {
  const { data, error } = await admin.from("feed_post_accounts").select("id, account_id, status").eq("feed_post_id", postId);
  if (error) return error.message;
  const atuais = (data ?? []) as { id: string; account_id: string; status: string }[];

  const novas = escolhidas.filter((id) => !atuais.some((a) => a.account_id === id));
  if (novas.length > 0) {
    const { error: e } = await admin.from("feed_post_accounts").insert(novas.map((id) => ({ feed_post_id: postId, account_id: id })));
    if (e) return e.message;
  }

  const naoSairam = atuais.filter((a) => a.status !== "success");
  const saem = naoSairam.filter((a) => !escolhidas.includes(a.account_id)).map((a) => a.id);
  if (saem.length > 0) {
    const { error: e } = await admin.from("feed_post_accounts").delete().in("id", saem);
    if (e) return e.message;
  }

  const ficam = naoSairam.filter((a) => escolhidas.includes(a.account_id)).map((a) => a.id);
  if (ficam.length > 0) {
    const { error: e } = await admin.from("feed_post_accounts").update({ status: "pending", tentativas: 0, error_message: null }).in("id", ficam);
    if (e) return e.message;
  }
  return null;
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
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
  const paths = ((midias ?? []) as Pick<FeedPostMedia, "media_path">[])
    .map((m) => m.media_path)
    .filter((p): p is string => !!p);
  if (paths.length > 0) {
    try {
      await admin.storage.from("feed-media").remove(paths);
    } catch {
      // Ignorado de propósito.
    }
  }

  return NextResponse.json({ ok: true });
}
