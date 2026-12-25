import { createAdminClient } from "@/lib/supabase/admin";
import { publicarPostFeed, publicarPostCarrossel, publicarCrossPostNaPagina, MetaApiError } from "@/lib/meta";
import { enviarEmail } from "@/lib/email";
import { MENSAGEM_ATRASO, passouDoHorario } from "@/lib/engines/atraso";
import { PARAR_FEED_MS } from "@/lib/engines/orcamento";
import { MENSAGEM_TRAVADO, ficouPreso } from "@/lib/engines/travados";
import { apagarArquivosSemUso } from "@/lib/feedMidias";
import { MENSAGEM_DIA_FECHADO, exigirDiasFechados, chaveDiaFechado, dataEmSaoPaulo } from "@/lib/diasFechados";
import type { Account, FeedPostAccount, FeedPostMedia } from "@/types/database";

function formatarDataHoraSaoPaulo(iso: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

// Motor de publicação do módulo de Publicações (feed/Reels/carrossel).
// Extraído de /api/cron/publicar-feed pra poder ser chamado tanto pela
// rota individual (debug manual) quanto pelo cron combinado
// /api/cron/publicar-tudo.
//
// Passo 5: Carrossel também é suportado agora — os 3 tipos do fluxo manual
// (foto avulsa, Reels, carrossel) já publicam de verdade.

// Uma falha numa conta-alvo só volta pra 'pending' (o próximo ciclo do
// cron, 5 min depois, tenta de novo sozinho pra essa conta) até esgotar
// essa quantidade de tentativas — só aí vira 'error' de verdade pra essa
// conta e entra no e-mail. Contas que já publicaram com sucesso não são
// re-tentadas.
const LIMITE_TENTATIVAS = 3;
// A função da Vercel morre aos 300s (maxDuration de /api/cron/publicar-tudo; era
// 60s até 12/2026): o cross-post só roda enquanto sobrar folga até esse
// orçamento, que deixa ~50s de margem pra registrar o resultado.
const ORCAMENTO_EXECUCAO_MS = 250_000;

export async function executarPublicarFeed(admin: ReturnType<typeof createAdminClient>) {
  const agoraISO = new Date().toISOString();
  const inicioExecucao = Date.now();

  await recuperarPostsTravados(admin);

  const { data: devidos, error } = await admin
    .from("feed_posts")
    .select("id, scheduled_at")
    .eq("status", "pending")
    .lte("scheduled_at", agoraISO)
    .order("scheduled_at", { ascending: true });

  if (error) {
    return { erro: error.message };
  }

  const resultados: Array<{ postId: string; status: string; detalhe?: string }> = [];

  // Contas com "dia fechado" não publicam nada nesse dia (ver src/lib/diasFechados.ts).
  const fila = (devidos ?? []) as { id: string; scheduled_at: string }[];
  const fechados = await exigirDiasFechados(
    admin,
    fila.length === 0 ? [] : [dataEmSaoPaulo(agoraISO), ...fila.map((p) => dataEmSaoPaulo(p.scheduled_at))]
  );

  let erroDeFila: string | null = null;

  for (const { id: postId } of fila) {
    if (Date.now() - inicioExecucao > PARAR_FEED_MS) break; // ver orcamento.ts
    // Reivindica o post antes de publicar (update condicional em status='pending'):
    // se dois ciclos do cron se sobrepuserem por qualquer motivo, só um consegue
    // "ganhar" o post — o outro vê 0 linhas afetadas e pula. Mesmo cuidado que já
    // existe no motor de Stories contra publicação duplicada.
    const { data: reivindicado, error: erroReivindicar } = await admin
      .from("feed_posts")
      .update({ status: "publishing", reivindicado_em: new Date().toISOString() })
      .eq("id", postId)
      .eq("status", "pending")
      .lte("scheduled_at", new Date().toISOString())
      .select("id");

    if (erroReivindicar) erroDeFila = erroReivindicar.message;
    if (!reivindicado || reivindicado.length === 0) continue;

    // Só depois de reivindicar lê o post inteiro: daqui em diante ninguém mais edita, e
    // vale a legenda, as contas e as mídias de agora (e não as de quando a fila foi lida).
    const { data: lido, error: erroLer } = await admin
      .from("feed_posts")
      .select("*, feed_post_media(*), feed_post_accounts(*, accounts(*))")
      .eq("id", postId)
      .single();
    if (erroLer || !lido) {
      erroDeFila = erroLer?.message ?? "publicação não encontrada";
      await admin.from("feed_posts").update({ status: "pending" }).eq("id", postId).eq("status", "publishing");
      continue;
    }
    const post = lido as any;

    // Sempre em ordem de position — pro carrossel isso é a ordem dos itens;
    // pra foto/Reels avulso é só a mídia única, na position 0.
    const midias = [...((post.feed_post_media ?? []) as FeedPostMedia[])].sort((a, b) => a.position - b.position);
    const contasAlvo = (post.feed_post_accounts ?? []) as (FeedPostAccount & { accounts: Account })[];
    // Só as que ainda estão 'pending' — as que já publicaram ('success') ou
    // já esgotaram as tentativas ('error') não são tocadas de novo.
    const diaDoPost = dataEmSaoPaulo(post.scheduled_at);
    // Contas fechadas nesse dia: cancela só pra elas (as outras publicam normal).
    let algumFechado = false;
    // Passou muito do horário: não publica fora de hora (ver atraso.ts).
    const atrasado = passouDoHorario(post.scheduled_at);
    let algumAtrasado = false;
    const atrasadas: { conta: string; mensagem: string }[] = [];
    const contasParaTentar: typeof contasAlvo = [];
    for (const c of contasAlvo.filter((c) => c.status === "pending")) {
      if (fechados.has(chaveDiaFechado(c.account_id, diaDoPost))) {
        await admin
          .from("feed_post_accounts")
          .update({ status: "error", error_message: MENSAGEM_DIA_FECHADO })
          .eq("id", c.id);
        algumFechado = true;
      } else if (atrasado) {
        // Se já tinha tentado e falhado, o motivo de verdade é o da falha.
        const mensagem = (c.tentativas > 0 && c.error_message) || MENSAGEM_ATRASO;
        await admin.from("feed_post_accounts").update({ status: "error", error_message: mensagem }).eq("id", c.id);
        algumAtrasado = true;
        if (c.accounts.is_active) atrasadas.push({ conta: c.accounts.name, mensagem });
      } else {
        contasParaTentar.push(c);
      }
    }

    if (midias.length === 0) {
      await admin
        .from("feed_posts")
        .update({ status: "error", error_message: "Publicação sem nenhuma mídia associada." })
        .eq("id", post.id);
      resultados.push({ postId: post.id, status: "error", detalhe: "sem mídia" });
      continue;
    }

    // Nunca deveria acontecer num post 'pending' recém-reivindicado (o
    // arquivo original só é apagado depois de status='success' — ver bloco
    // no fim deste loop), mas o TypeScript não sabe disso e a checagem é
    // barata: se por algum motivo a mídia já não existir mais, marca erro
    // em vez de mandar uma URL nula pro Instagram.
    const midiaSemArquivo = midias.some((m) => !m.media_url);
    if (midiaSemArquivo) {
      await admin
        .from("feed_posts")
        .update({
          status: "error",
          error_message: "A mídia original já não está mais disponível pra publicar (estado inesperado).",
        })
        .eq("id", post.id);
      resultados.push({ postId: post.id, status: "error", detalhe: "mídia já removida" });
      continue;
    }
    const midiasComUrl = midias as (FeedPostMedia & { media_url: string })[];

    // Seeds a partir do estado que já veio de rodadas anteriores (posts
    // retentados passam por aqui de novo) — accounts 'success'/'error' de
    // antes contam pro resultado final mesmo que não sejam re-tentadas
    // nesta rodada.
    // Cross-post pro Facebook fica pra DEPOIS de salvar o status do post (ver
    // mais abaixo): o envio de um Reels pro Facebook é lento e, feito aqui no
    // meio, estourava o limite de 60s da função — o Instagram já tinha
    // publicado, mas o post ficava preso em "publicando" (achado em 14/11/2026).
    const crossPostsPendentes: { contaAlvo: (typeof contasParaTentar)[number]; conta: Account }[] = [];
    let algumSucesso = contasAlvo.some((c) => c.status === "success");
    // Contas que já estavam em erro ANTES desta rodada (inclui "dia fechado" de
    // rodadas anteriores) contam como erro definitivo; as fechadas agora, não
    // entram aqui — ver `algumFechado`.
    let algumErroDefinitivo = algumAtrasado || contasAlvo.some((c) => c.status === "error");
    let aindaPendente = false;
    const falhasPorConta: { conta: string; mensagem: string }[] = [...atrasadas];

    async function falharTentativaConta(contaAlvo: FeedPostAccount, conta: Account, mensagem: string) {
      const tentativas = (contaAlvo.tentativas ?? 0) + 1;
      const esgotou = tentativas >= LIMITE_TENTATIVAS;
      await admin
        .from("feed_post_accounts")
        .update({ status: esgotou ? "error" : "pending", tentativas, error_message: mensagem })
        .eq("id", contaAlvo.id);

      if (esgotou) {
        algumErroDefinitivo = true;
        // Conta pausada de propósito: não entra no e-mail de erro.
        if (conta.is_active) falhasPorConta.push({ conta: conta.name, mensagem });
      } else {
        aindaPendente = true;
      }
    }

    for (const contaAlvo of contasParaTentar) {
      const conta = contaAlvo.accounts;

      if (!conta.is_active) {
        await falharTentativaConta(contaAlvo, conta, "Conta está pausada — retome a conta pra publicar nela.");
        continue;
      }

      // Convite de collab: não convida a própria conta (ela é a autora do post).
      const colaboradoresPedidos = ((post.colaboradores ?? []) as string[]).filter(
        (u) => u !== (conta.ig_username ?? "").toLowerCase()
      );
      // O collab nunca pode travar o post: se o Instagram recusar o convite, o
      // post sai sem ele (ver criarContainerComColaboradores) e o Victor é
      // avisado por e-mail. E na ÚLTIMA tentativa (se as anteriores falharam
      // por qualquer motivo) o convite é retirado, pro post sair mesmo assim.
      const ultimaTentativa = (contaAlvo.tentativas ?? 0) + 1 >= LIMITE_TENTATIVAS;
      const colaboradores = ultimaTentativa ? [] : colaboradoresPedidos;
      const semColab: { motivo: string | null } = {
        motivo:
          ultimaTentativa && colaboradoresPedidos.length > 0
            ? "as tentativas anteriores de publicar falharam, então na última o convite foi retirado pro post sair"
            : null,
      };
      const aoRecusarColaboradores = (motivo: string) => {
        semColab.motivo = `o Instagram recusou o convite (${motivo})`;
      };

      try {
        const igMediaId =
          post.media_type === "CAROUSEL"
            ? await publicarPostCarrossel({
                igUserId: conta.ig_user_id,
                pageAccessToken: conta.page_access_token,
                itens: midiasComUrl.map((m) => ({ mediaUrl: m.media_url, mediaType: m.media_type })),
                caption: post.caption,
                colaboradores,
                aoRecusarColaboradores,
              })
            : await publicarPostFeed({
                igUserId: conta.ig_user_id,
                pageAccessToken: conta.page_access_token,
                mediaUrl: midiasComUrl[0].media_url,
                mediaType: post.media_type === "REELS" ? "REELS" : midiasComUrl[0].media_type,
                caption: post.caption,
                shareToFeed: post.media_type === "REELS" ? post.share_to_feed : undefined,
                colaboradores,
                aoRecusarColaboradores,
              });

        await admin
          .from("feed_post_accounts")
          .update({
            status: "success",
            ig_media_id: igMediaId,
            published_at: new Date().toISOString(),
            error_message: null,
          })
          .eq("id", contaAlvo.id);

        algumSucesso = true;

        // Saiu sem o collab: avisa pra convidar na mão pelo app do Instagram.
        if (semColab.motivo && colaboradoresPedidos.length > 0) {
          await enviarEmail({
            assunto: `Post publicado SEM collab — ${conta.name}`,
            corpo:
              `A publicação de ${formatarDataHoraSaoPaulo(post.scheduled_at)} na conta "${conta.name}" foi ao ar, ` +
              `mas SEM o convite de collab para ${colaboradoresPedidos.map((c) => `@${c}`).join(", ")}: ${semColab.motivo}.\n\n` +
              `Pra convidar: abra o post no Instagram, toque em Editar, depois em Marcar pessoas e Convidar colaborador. ` +
              `Confira também se o @ está certo e se a conta aceita convites de collab.`,
          });
        }

        // Cross-post pro Facebook: best-effort, só depois que o Instagram já
        // saiu de verdade (e depois do status do post ser salvo). Uma falha
        // nunca mexe no status do Instagram nem entra no e-mail de erro — só
        // fica registrada, ver supabase/cross-post-facebook.sql.
        if (conta.cross_post_facebook) crossPostsPendentes.push({ contaAlvo, conta });
      } catch (err) {
        const msg = err instanceof MetaApiError || err instanceof Error ? err.message : "Erro desconhecido";
        await falharTentativaConta(contaAlvo, conta, msg);
      }
    }

    // Status final do post: "pending" enquanto sobrar conta ainda
    // tentando, "success" só se TODAS as contas-alvo publicaram, "error" se
    // pelo menos uma esgotou as tentativas.
    const statusFinal = aindaPendente ? "pending" : algumErroDefinitivo || algumFechado ? "error" : "success";
    await admin
      .from("feed_posts")
      .update({
        status: statusFinal,
        published_at: algumSucesso ? new Date().toISOString() : null,
        error_message: falhasPorConta.length > 0 || (algumErroDefinitivo && !algumFechado)
          ? "Falhou em pelo menos uma conta-alvo — veja o detalhe por conta."
          : algumFechado
            ? MENSAGEM_DIA_FECHADO
            : null,
      })
      .eq("id", post.id);

    // Só manda e-mail quando o post realmente chegou num estado final
    // ("error" só acontece depois de esgotar as tentativas de cada conta
    // que falhou) — enquanto estiver "pending" o próximo ciclo do cron
    // tenta de novo sozinho, sem alarme falso por uma falha passageira.
    if (statusFinal === "error" && falhasPorConta.length > 0) {
      await enviarEmail({
        assunto: `Erro ao publicar no Feed — ${post.media_type}`,
        corpo:
          `A publicação agendada pra ${formatarDataHoraSaoPaulo(post.scheduled_at)} teve erro em ` +
          `${falhasPorConta.length} conta(s):\n\n` +
          falhasPorConta.map((f) => `• ${f.conta}: ${f.mensagem}`).join("\n") +
          `\n\nAbra o Social Base na tela Hoje: lá tem o botão para resolver e mandar de novo.`,
      });
    }

    // Cross-post pro Facebook, agora que o status do post já está salvo. Cada
    // envio tem tempo máximo (e só roda se ainda sobrar folga dentro dos 60s da
    // função); se não der, fica registrado como erro e a mídia NÃO é apagada
    // agora (a poda de posts antigos cuida dela depois).
    let crossPostFalhou = false;
    for (const { contaAlvo, conta } of crossPostsPendentes) {
      const restanteMs = ORCAMENTO_EXECUCAO_MS - (Date.now() - inicioExecucao);
      if (restanteMs < 8_000) {
        crossPostFalhou = true;
        await admin
          .from("feed_post_accounts")
          .update({ fb_cross_post_status: "error", fb_cross_post_error: "Sem tempo nesta rodada pra enviar ao Facebook." })
          .eq("id", contaAlvo.id);
        continue;
      }
      try {
        await Promise.race([
          publicarCrossPostNaPagina({
            pageId: conta.page_id,
            pageAccessToken: conta.page_access_token,
            mediaType: post.media_type,
            itens: midiasComUrl.map((m) => ({ mediaUrl: m.media_url, mediaType: m.media_type })),
            caption: post.caption,
          }),
          new Promise<never>((_, rejeitar) =>
            setTimeout(() => rejeitar(new Error("O Facebook demorou demais pra responder.")), Math.min(30_000, restanteMs))
          ),
        ]);
        await admin
          .from("feed_post_accounts")
          .update({ fb_cross_post_status: "success", fb_cross_post_error: null })
          .eq("id", contaAlvo.id);
      } catch (err) {
        crossPostFalhou = true;
        const msg = err instanceof MetaApiError || err instanceof Error ? err.message : "Erro desconhecido";
        await admin
          .from("feed_post_accounts")
          .update({ fb_cross_post_status: "error", fb_cross_post_error: msg })
          .eq("id", contaAlvo.id);
      }
    }

    // Publicou com sucesso em todas as contas-alvo? A mídia original não
    // precisa mais ficar no Storage — o Instagram já buscou ela na hora de
    // publicar, e a miniatura pequena (gerada no navegador pro fluxo manual,
    // ou pelo próprio Drive pro fluxo automático — sempre presente antes do
    // post chegar aqui) continua representando o post na tela. Apaga na
    // hora, em vez de esperar a poda dos 15 mais antigos: mídia original
    // costuma ser MB, a miniatura é só alguns KB de texto no banco — não
    // faz sentido manter o arquivo grande por dias só pra um post que já
    // foi ao ar. Best-effort: se der algum problema aqui, não desfaz nem
    // afeta o status já salvo acima — o pior caso é um arquivo esquecido no
    // bucket, não um post com status errado.
    if (statusFinal === "success" && !crossPostFalhou) {
      try {
        await admin
          .from("feed_post_media")
          .update({ media_url: null, media_path: null })
          .eq("feed_post_id", post.id);
        await apagarArquivosSemUso(admin, midias.map((m) => m.media_path));
      } catch {
        // Ignorado de propósito — ver comentário acima.
      }
    }

    resultados.push({ postId: post.id, status: statusFinal });
  }

  const podados = await podarPublicacoesAntigas(admin);

  return {
    executadoEm: agoraISO,
    candidatos: fila.length,
    publicados: resultados.filter((r) => r.status === "success").length,
    falhas: resultados.filter((r) => r.status === "error").length,
    detalhes: resultados,
    podados,
    ...(erroDeFila ? { erro: `Não consegui iniciar publicações: ${erroDeFila}` } : {}),
  };
}

// Rede de segurança: post preso em "publicando" por mais de 15 min (a função
// morreu no meio). NUNCA publica de novo por conta própria: quando a função
// morre no meio, o Instagram muitas vezes JÁ publicou e só o registro ficou
// pra trás — repostar duplicaria (aconteceu em 14/11/2026, com três posts
// antigos). Então só FECHA o registro: contas que já publicaram contam como
// sucesso; conta ainda pendente vira erro, com e-mail pro Victor conferir no
// Instagram e, se precisar, publicar manualmente.
async function recuperarPostsTravados(admin: ReturnType<typeof createAdminClient>) {
  try {
    const { data: publicando } = await admin
      .from("feed_posts")
      .select("id, media_type, scheduled_at, reivindicado_em, feed_post_accounts(id, status, published_at, accounts(name))")
      .eq("status", "publishing");
    for (const p of ((publicando ?? []) as any[]).filter(ficouPreso)) {
      const contas = (p.feed_post_accounts ?? []) as { id: string; status: string; published_at: string | null; accounts: { name: string } | null }[];
      if (contas.length === 0) continue;
      const pendentes = contas.filter((c) => c.status === "pending");
      for (const c of pendentes) {
        await admin
          .from("feed_post_accounts")
          .update({ status: "error", error_message: MENSAGEM_TRAVADO })
          .eq("id", c.id);
      }
      const publicadoEm = contas.map((c) => c.published_at).filter((d): d is string => !!d).sort().pop() ?? null;
      const houveErro = pendentes.length > 0 || contas.some((c) => c.status === "error");
      const { data: fechado } = await admin
        .from("feed_posts")
        .update({
          status: houveErro ? "error" : "success",
          published_at: publicadoEm,
          error_message: houveErro ? "Falhou em pelo menos uma conta-alvo — veja o detalhe por conta." : null,
        })
        .eq("id", p.id)
        .eq("status", "publishing")
        .select("id");
      if (pendentes.length > 0 && fechado && fechado.length > 0) {
        await enviarEmail({
          assunto: `Post travado — confira no Instagram (${p.media_type})`,
          corpo:
            `Uma publicação agendada pra ${formatarDataHoraSaoPaulo(p.scheduled_at)} ficou presa no meio da execução, ` +
            `nas contas: ${pendentes.map((c) => c.accounts?.name ?? "—").join(", ")}.\n\n` +
            `Ela NÃO foi publicada de novo automaticamente (podia já estar no ar). ` +
            `Confira no Instagram e, se não saiu, abra o Social Base na tela Hoje para mandar de novo.`,
        });
      }
    }
  } catch {
    // Rede de segurança: nunca atrapalha a rodada normal.
  }
}

// Quantos posts publicados ficam guardados na tela (só o registro + a
// miniatura pequena — o arquivo original já foi apagado na hora, ver bloco
// acima). Só conta publicações com status "success" — as pendentes/com erro
// nunca são tocadas aqui, precisam continuar visíveis até serem resolvidas.
const LIMITE_PUBLICACOES_PUBLICADAS = 15;

// Roda a cada ciclo do cron (a cada 5 min): apaga o registro dos posts
// publicados mais antigos que isso (até 200 de uma vez, o suficiente pra
// zerar qualquer atraso em poucos ciclos) — normalmente não sobra arquivo
// nenhum no Storage pra remover aqui (isso já foi feito na hora da
// publicação), mas o remove() abaixo cobre qualquer caso em que aquele
// passo tenha falhado antes. Best-effort e isolado: se algo aqui falhar,
// não afeta em nada o que já foi publicado acima nesta mesma execução.
async function podarPublicacoesAntigas(admin: ReturnType<typeof createAdminClient>): Promise<number> {
  try {
    const { data: antigos } = await admin
      .from("feed_posts")
      .select("id, feed_post_media(media_path)")
      .eq("status", "success")
      .order("published_at", { ascending: false })
      .range(LIMITE_PUBLICACOES_PUBLICADAS, LIMITE_PUBLICACOES_PUBLICADAS + 199);

    if (!antigos || antigos.length === 0) return 0;

    const paths = (antigos as any[])
      .flatMap((p) => (p.feed_post_media ?? []).map((m: { media_path: string | null }) => m.media_path))
      .filter((p): p is string => !!p);

    const { error } = await admin
      .from("feed_posts")
      .delete()
      .in("id", antigos.map((p) => p.id));

    if (error) return 0;

    await apagarArquivosSemUso(admin, paths);

    return antigos.length;
  } catch {
    return 0;
  }
}
