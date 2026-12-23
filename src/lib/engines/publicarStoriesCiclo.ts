import { agoraEmSaoPaulo } from "@/lib/days";
import { createAdminClient } from "@/lib/supabase/admin";
import { publicarStory, MetaApiError } from "@/lib/meta";
import { crossPostStoryFacebook } from "@/lib/crossPostStoryFacebook";
import { enviarEmail } from "@/lib/email";
import { PARAR_STORIES_MS } from "@/lib/engines/orcamento";
import { recuperarStoriesTravados } from "@/lib/engines/travados";
import { restaurarDoBackup } from "@/lib/backupCiclo";
import { MENSAGEM_DIA_FECHADO, exigirDiasFechados, chaveDiaFechado } from "@/lib/diasFechados";
import type { Account, StoryCicloPost } from "@/types/database";

function formatarDataHoraSaoPaulo(iso: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

// Motor de publicação do Story Engine. Extraído de
// /api/cron/publicar-stories-ciclo pra poder ser chamado tanto pela rota
// individual (debug manual) quanto pelo cron combinado
// /api/cron/publicar-tudo. Mesmo padrão de "reivindica antes de publicar"
// (update condicional em status='pending') dos outros motores.

// Uma falha só volta pra 'pending' (o próximo ciclo do cron, 5 min depois,
// tenta de novo sozinho) até esgotar essa quantidade de tentativas — só aí
// vira 'error' de verdade e manda o e-mail.
const LIMITE_TENTATIVAS = 3;

// O arquivo existe de verdade? (Um HEAD no link público; erro de rede não
// conta como "faltando" — só um 404/4xx do Storage.)
async function arquivoExiste(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(8_000) });
    return !(res.status >= 400 && res.status < 500);
  } catch {
    return true;
  }
}

// Troca a imagem do Story pela próxima da fila da categoria (a mais tempo sem
// uso, com arquivo existente) — função do banco trocar_item_story_ciclo.
async function trocarPelaProxima(
  admin: ReturnType<typeof createAdminClient>,
  postId: string
): Promise<{ media_url: string; media_path: string; media_type: StoryCicloPost["media_type"] } | null> {
  const { data } = await admin.rpc("trocar_item_story_ciclo", { p_post_id: postId }).single<{ trocado: boolean }>();
  if (!data?.trocado) return null;
  const { data: post } = await admin.from("story_ciclo_posts").select("media_url, media_path, media_type").eq("id", postId).single();
  return post && post.media_url ? (post as { media_url: string; media_path: string; media_type: StoryCicloPost["media_type"] }) : null;
}

// Tolerância pra publicar atrasado (mesma ideia dos Stories semanais).
const TOLERANCIA_ATRASO_MS = 2 * 60 * 60 * 1000;

export async function executarPublicarStoriesCiclo(admin: ReturnType<typeof createAdminClient>) {
  const agoraISO = new Date().toISOString();

  const inicio = Date.now();
  await recuperarStoriesTravados(admin, "story_ciclo_posts", "Story Engine");

  const { data: devidos, error } = await admin
    .from("story_ciclo_posts")
    .select("*, accounts(*)")
    .eq("status", "pending")
    .lte("scheduled_at", agoraISO)
    .order("scheduled_at", { ascending: true });

  if (error) {
    return { erro: error.message };
  }

  const resultados: Array<{ postId: string; status: string; detalhe?: string }> = [];

  // Contas com "dia fechado" não publicam nada nesse dia (ver src/lib/diasFechados.ts).
  const fechados = await exigirDiasFechados(
    admin,
    ((devidos ?? []) as StoryCicloPost[]).map((p) => p.dia)
  );

  async function falharTentativa(item: StoryCicloPost, conta: Account, msg: string) {
    const tentativas = (item.tentativas ?? 0) + 1;
    const esgotou = tentativas >= LIMITE_TENTATIVAS;

    await admin
      .from("story_ciclo_posts")
      .update({ status: esgotou ? "error" : "pending", tentativas, error_message: msg })
      .eq("id", item.id);

    resultados.push({ postId: item.id, status: esgotou ? "error" : "pending", detalhe: msg });

    // Conta pausada de propósito: não faz sentido avisar por e-mail.
    if (!esgotou || !conta.is_active) return;

    await enviarEmail({
      assunto: `Erro ao publicar Story do Story Engine — ${conta.name}`,
      corpo:
        `A conta "${conta.name}" teve um erro ao tentar publicar um Story do Story Engine agendado ` +
        `pra ${formatarDataHoraSaoPaulo(item.scheduled_at)}, depois de ${tentativas} tentativas.\n\n` +
        `Erro: ${msg}\n\n` +
        `Publica esse Story manualmente.` +
        (item.media_url ? `\n\nArte: ${item.media_url}` : ""),
    });
  }

  let erroDeFila: string | null = null;

  for (const item of (devidos ?? []) as (StoryCicloPost & { accounts: Account })[]) {
    if (Date.now() - inicio > PARAR_STORIES_MS) break; // ver orcamento.ts
    // Dia fechado: cancela esse Story (não fica pendente pra sair no dia
    // seguinte) e devolve a imagem pra fila da categoria.
    if (fechados.has(chaveDiaFechado(item.account_id, item.dia))) {
      await admin
        .from("story_ciclo_posts")
        .update({ status: "error", error_message: MENSAGEM_DIA_FECHADO })
        .eq("id", item.id)
        .eq("status", "pending");
      if (item.item_id) await admin.from("story_ciclo_item").update({ usado_em: null }).eq("id", item.item_id);
      resultados.push({ postId: item.id, status: "fechado" });
      continue;
    }

    // Passou muito do horário (ex.: projeto parado, falha de geração): não
    // publica fora de hora. Cancela e devolve a imagem pra fila.
    if (Date.now() - new Date(item.scheduled_at).getTime() > TOLERANCIA_ATRASO_MS) {
      await admin
        .from("story_ciclo_posts")
        .update({ status: "error", error_message: "Passou mais de 2 horas do horário — não foi publicado fora de hora." })
        .eq("id", item.id)
        .eq("status", "pending");
      if (item.item_id) await admin.from("story_ciclo_item").update({ usado_em: null }).eq("id", item.item_id);
      resultados.push({ postId: item.id, status: "atrasado" });
      continue;
    }

    const { data: reivindicado, error: erroReivindicar } = await admin
      .from("story_ciclo_posts")
      .update({ status: "publishing", reivindicado_em: new Date().toISOString() })
      .eq("id", item.id)
      .eq("status", "pending")
      .select("id");

    if (erroReivindicar) erroDeFila = erroReivindicar.message;
    if (!reivindicado || reivindicado.length === 0) continue;

    const conta = item.accounts;

    if (!conta.is_active) {
      await falharTentativa(item, conta, "Conta está pausada — retome a conta pra publicar o Story.");
      continue;
    }

    if (!item.media_url) {
      await falharTentativa(item, conta, "A mídia original já não está mais disponível pra publicar (estado inesperado).");
      continue;
    }

    // Arquivo da imagem escolhida sumiu? Em vez de falhar, usa a próxima
    // imagem da fila da categoria e publica no mesmo ciclo.
    if (!(await arquivoExiste(item.media_url)) && !(item.media_path && (await restaurarDoBackup(admin, item.media_path)))) {
      const nova = await trocarPelaProxima(admin, item.id);
      if (!nova) {
        await falharTentativa(item, conta, "A imagem escolhida perdeu o arquivo e não há outra imagem com arquivo nessa categoria.");
        continue;
      }
      Object.assign(item, nova);
    }

    try {
      const igMediaId = await publicarStory({
        igUserId: conta.ig_user_id,
        pageAccessToken: conta.page_access_token,
        mediaUrl: item.media_url,
        mediaType: item.media_type,
      });

      await admin
        .from("story_ciclo_posts")
        .update({ status: "success", ig_media_id: igMediaId, published_at: new Date().toISOString(), error_message: null })
        .eq("id", item.id);

      // Conta mais um uso da imagem (adesivo da galeria). Relê o item do post:
      // se a imagem foi trocada pela próxima da fila, vale a que saiu de fato.
      try {
        const { data: usado } = await admin.from("story_ciclo_posts").select("item_id").eq("id", item.id).single();
        if (usado?.item_id) await admin.rpc("incrementar_uso_item_ciclo", { p_item_id: usado.item_id });
      } catch {
        // Contador é só enfeite: nunca atrapalha a publicação.
      }

      // Antes de apagar a cópia abaixo: o Facebook também precisa buscar a mídia.
      await crossPostStoryFacebook(admin, {
        conta,
        origem: "story_engine",
        refId: item.id,
        dia: item.dia,
        mediaUrl: item.media_url,
        mediaType: item.media_type,
      });

      // Publicou com sucesso: só "solta" o Story do arquivo. O arquivo em si
      // NUNCA é apagado aqui — media_path é o MESMO arquivo do item da
      // categoria (o Story não tem cópia própria), e o item volta a ser
      // usado quando a vez dele chegar no ciclo. Antes, esse trecho apagava
      // o arquivo achando que era uma cópia; resultado: cada imagem só
      // funcionava uma vez e, no 2º ciclo, o Instagram recebia um link morto
      // ("Only photo or video can be accepted as media type") — corrigido em
      // 05/10/2026. A miniatura continua representando o Story na tela.
      await admin.from("story_ciclo_posts").update({ media_url: null, media_path: null }).eq("id", item.id);

      resultados.push({ postId: item.id, status: "success" });
    } catch (err) {
      const msg = err instanceof MetaApiError || err instanceof Error ? err.message : "Erro desconhecido";
      // O Instagram recusou a mídia em si ("Only photo or video...") — a
      // próxima tentativa já usa a próxima imagem da fila.
      if (/only photo or video/i.test(msg)) await trocarPelaProxima(admin, item.id);
      await falharTentativa(item, conta, msg);
    }
  }

  const podados = await podarPostsAntigos(admin);

  return {
    executadoEm: agoraISO,
    candidatos: (devidos ?? []).length,
    publicados: resultados.filter((r) => r.status === "success").length,
    falhas: resultados.filter((r) => r.status === "error").length,
    detalhes: resultados,
    podados,
    ...(erroDeFila ? { erro: `Não consegui iniciar publicações: ${erroDeFila}` } : {}),
  };
}

// Só guarda os Stories publicados dos últimos dias na tela, pra não crescer
// sem limite. Poda por DATA, nunca por quantidade: antes mantinha só os 15
// últimos de todas as contas, e com isso os Stories de hoje já publicados
// eram apagados à noite — o gerador achava que o horário ainda não tinha
// Story no dia e publicava tudo de novo (bug de 23/10/2026, Stop Bike).
const DIAS_PARA_GUARDAR = 3;

async function podarPostsAntigos(admin: ReturnType<typeof createAdminClient>): Promise<number> {
  try {
    const limite = new Date(`${agoraEmSaoPaulo().dataISO}T12:00:00Z`);
    limite.setUTCDate(limite.getUTCDate() - DIAS_PARA_GUARDAR);

    const { data: antigos } = await admin
      .from("story_ciclo_posts")
      .select("id")
      .eq("status", "success")
      .lt("dia", limite.toISOString().slice(0, 10))
      .limit(200);

    if (!antigos || antigos.length === 0) return 0;

    const { error } = await admin
      .from("story_ciclo_posts")
      .delete()
      .in("id", antigos.map((p) => p.id));

    if (error) return 0;

    // Não apaga arquivo nenhum: o arquivo é do item da categoria (ver acima).

    return antigos.length;
  } catch {
    return 0;
  }
}
