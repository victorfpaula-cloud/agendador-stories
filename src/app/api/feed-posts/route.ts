import { normalizarColaboradores } from "@/lib/colaboradores";
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { COLUNAS_DO_POST } from "@/lib/feed";
import { ajustarMidias, apagarArquivosSemUso, erroDasMidias, tipoDoPost, type MidiaEnviada } from "@/lib/feedMidias";
import { erroDaLegenda } from "@/lib/legenda";

export const maxDuration = 60;

// Cria uma publicação agendada (feed/Reels/carrossel). Cobre broadcast pra
// várias contas de uma vez desde o passo 3: mesma mídia + mesma legenda,
// publicadas em cada conta escolhida, com status individual por conta.
// Desde o passo 5, o TIPO do post é decidido automaticamente pela
// quantidade/tipo de arquivo enviado — sem precisar marcar nada na tela:
// 1 vídeo = Reels, 1 foto = post normal no feed, 2 ou mais arquivos =
// carrossel (pode misturar foto e vídeo).
export async function POST(req: NextRequest) {
  const admin = createAdminClient();
  const body = await req.json().catch(() => null);

  const caption = String(body?.caption ?? "");
  const erroLegenda = erroDaLegenda(caption);
  if (erroLegenda) {
    return NextResponse.json({ erro: erroLegenda }, { status: 400 });
  }
  // Colaboradores (collab): @ de até 3 contas convidadas na hora de publicar.
  const { lista: colaboradores, erro: erroColab } = normalizarColaboradores(body?.colaboradores);
  if (erroColab) {
    return NextResponse.json({ erro: erroColab }, { status: 400 });
  }
  // "Publicar agora": o horário vira o instante atual — o cron (a cada 5 min)
  // pega no próximo ciclo, já que publica tudo com scheduled_at <= agora.
  const publicarAgora = body?.publicarAgora === true;
  const scheduledAt = publicarAgora ? new Date().toISOString() : String(body?.scheduledAt ?? "");
  const accountIds: string[] = Array.isArray(body?.accountIds)
    ? body.accountIds.filter((x: unknown) => typeof x === "string" && x)
    : [];
  // Post novo só tem mídia nova: `id` (a que já está guardada) só vale na edição.
  const mediaItems: MidiaEnviada[] = (Array.isArray(body?.media) ? body.media : []).map((m: MidiaEnviada | null) => ({ ...m, id: undefined }));

  if (accountIds.length === 0) {
    return NextResponse.json({ erro: "Escolha ao menos uma conta." }, { status: 400 });
  }
  if (!scheduledAt || Number.isNaN(Date.parse(scheduledAt))) {
    return NextResponse.json({ erro: "Escolha uma data e horário válidos." }, { status: 400 });
  }
  if (!publicarAgora && new Date(scheduledAt).getTime() <= Date.now()) {
    return NextResponse.json({ erro: "A data/horário do agendamento precisa ser no futuro." }, { status: 400 });
  }
  const erroMidias = erroDasMidias(mediaItems);
  if (erroMidias) {
    return NextResponse.json({ erro: erroMidias }, { status: 400 });
  }

  const { data: contasEncontradas } = await admin.from("accounts").select("id").in("id", accountIds);
  if (!contasEncontradas || contasEncontradas.length !== accountIds.length) {
    return NextResponse.json({ erro: "Uma ou mais contas selecionadas não foram encontradas." }, { status: 404 });
  }

  const mediaType = tipoDoPost(mediaItems);
  const { antigos, novos } = await ajustarMidias(admin, mediaItems, mediaType === "CAROUSEL");

  try {
    const { data: post, error: erroPost } = await admin
      .from("feed_posts")
      .insert({
        caption,
        // "Publicar agora" só entra na fila no fim, já com mídias e contas gravadas:
        // o motor podia pegar o post pela metade.
        scheduled_at: publicarAgora ? new Date(Date.now() + 10 * 60_000).toISOString() : scheduledAt,
        media_type: mediaType,
        share_to_feed: mediaType === "REELS", // Reels sempre aparece no feed também — sem precisar escolher
        colaboradores,
      })
      .select("*")
      .single();

    if (erroPost || !post) throw new Error(erroPost?.message || "Erro ao criar a publicação.");

    // Uma linha por arquivo enviado, na ordem em que foram escolhidos — pro
    // carrossel isso vira a ordem dos itens; pra foto/Reels avulso é só uma
    // linha só, na position 0.
    const midias = mediaItems.map((m, index) => ({
      feed_post_id: post.id,
      position: index,
      media_url: m.url,
      media_path: m.path,
      media_type: m.mediaType,
      thumbnail_data_url: m.thumbnailDataUrl ?? null,
    }));

    const { error: erroMedia } = await admin.from("feed_post_media").insert(midias);

    if (erroMedia) {
      // Desfaz o post criado — evita deixar uma publicação "fantasma" sem
      // nenhuma mídia associada, que o cron não saberia o que fazer com ela.
      await admin.from("feed_posts").delete().eq("id", post.id);
      throw new Error(erroMedia.message);
    }

    // Insert em lote: se qualquer conta da lista falhar (ex: id inválido),
    // o Postgres desfaz o lote inteiro sozinho — nunca fica pela metade.
    const { error: erroContas } = await admin
      .from("feed_post_accounts")
      .insert(accountIds.map((accountId) => ({ feed_post_id: post.id, account_id: accountId })));

    if (erroContas) {
      // Cascade cuida de apagar a(s) mídia(s) junto (on delete cascade em feed_post_media).
      await admin.from("feed_posts").delete().eq("id", post.id);
      throw new Error(erroContas.message);
    }

    if (publicarAgora) {
      const { error: erroAgora } = await admin.from("feed_posts").update({ scheduled_at: new Date().toISOString() }).eq("id", post.id);
      if (erroAgora) {
        await admin.from("feed_posts").delete().eq("id", post.id);
        throw new Error(erroAgora.message);
      }
    }

    // Post gravado: os originais das fotos cortadas não servem mais.
    await apagarArquivosSemUso(admin, antigos);

    const { data: postCompleto, error: erroFetch } = await admin
      .from("feed_posts")
      .select(COLUNAS_DO_POST)
      .eq("id", post.id)
      .single();

    if (erroFetch || !postCompleto) {
      throw new Error(erroFetch?.message || "Publicação criada, mas houve erro ao carregar os detalhes.");
    }

    return NextResponse.json({ post: postCompleto });
  } catch (err) {
    // Os arquivos enviados continuam lá, para tentar de novo com os mesmos.
    await apagarArquivosSemUso(admin, novos);
    const msg = err instanceof Error ? err.message : "Erro ao agendar a publicação.";
    return NextResponse.json({ erro: msg }, { status: 500 });
  }
}
