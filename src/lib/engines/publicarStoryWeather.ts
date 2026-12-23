import { createAdminClient } from "@/lib/supabase/admin";
import { agoraEmSaoPaulo } from "@/lib/days";
import { publicarStory, MetaApiError } from "@/lib/meta";
import { crossPostStoryFacebook } from "@/lib/crossPostStoryFacebook";
import { enviarEmail } from "@/lib/email";
import { exigirDiasFechados, chaveDiaFechado } from "@/lib/diasFechados";
import {
  CHUVA_MIN_HORAS_DIFERENTES,
  CHUVA_MIN_LEITURAS,
  CHUVA_MIN_MINUTOS,
  chuvaVaiContinuar,
  indicaCalor,
  indicaChuva,
  indicaFrio,
  lerPrevisao,
  type Leitura,
} from "@/lib/weather";
import type { Account } from "@/types/database";

// Story Weather: publica um Story pronto quando o tempo combina.
//  - Chuva: só em dia CHUVOSO — leituras seguidas indicando chuva por pelo
//    menos 90 min (em 2 horas de previsão diferentes) e chuva prevista em pelo
//    menos 4 das próximas 6 horas. Uma leitura sem chuva zera a contagem.
//    No máximo N por dia, com ≥3h entre uma e outra.
//  - Calor: uma vez por dia, quando a máxima prevista pra hoje bate o valor
//    configurado.
//  - Só UM tipo por dia: se chuva, calor ou frio já saiu hoje, os outros não saem.
//  - Frio: uma vez por dia, quando a temperatura de agora está no valor
//    configurado ou abaixo, confirmada em duas leituras seguidas.
// Só age dentro da janela de horário da conta, respeita conta pausada e dia
// fechado, e nunca apaga arquivo nenhum. Falha de previsão = não publica.
type Admin = ReturnType<typeof createAdminClient>;

type Config = {
  account_id: string;
  ativo: boolean;
  cidade: string | null;
  latitude: number | null;
  longitude: number | null;
  chuva_ativa: boolean;
  calor_ativo: boolean;
  calor_graus: number;
  janela_inicio: string;
  janela_fim: string;
  max_chuva_por_dia: number;
  frio_ativo: boolean;
  frio_graus: number;
  frio_confirmacoes: number;
  chuva_confirmacoes: number;
  chuva_desde: string | null;
  chuva_horas: string[] | null;
  ultima_checagem: string | null;
  accounts: Account;
};

type Item = { id: string; media_url: string; media_type: "IMAGE" | "VIDEO" };

const INTERVALO_CHECAGEM_MS = 10 * 60 * 1000;
const INTERVALO_ENTRE_CHUVAS_MS = 3 * 60 * 60 * 1000;
const MAX_ERROS_POR_DIA = 3;

const minutos = (hhmm: string) => {
  const [h, m] = hhmm.split(":");
  return Number(h) * 60 + Number(m);
};

async function arquivoExiste(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(8_000) });
    return !(res.status >= 400 && res.status < 500);
  } catch {
    return true;
  }
}

// Arte que está há mais tempo sem uso (com arquivo existente).
async function escolherItem(admin: Admin, accountId: string, tipo: "chuva" | "calor" | "frio"): Promise<Item | null> {
  const { data } = await admin
    .from("story_weather_itens")
    .select("id, media_url, media_type")
    .eq("account_id", accountId)
    .eq("tipo", tipo)
    .order("usado_em", { ascending: true, nullsFirst: true })
    .limit(10);
  for (const item of (data ?? []) as Item[]) {
    if (await arquivoExiste(item.media_url)) return item;
  }
  return null;
}

// Regra do Victor: o Story Weather só sai se a conta JÁ publicou alguma coisa
// hoje em qualquer setor (Stories semanais, Story Engine, Agendamento
// Único, Feed/Reels). Sem nenhuma publicação no dia = provavelmente fechado.
// O próprio Story Weather não conta. Na dúvida (erro de leitura), não publica.
export async function contaPublicouHoje(admin: Admin, accountId: string, dia: string): Promise<boolean> {
  const inicio = new Date(`${dia}T00:00:00-03:00`).toISOString();
  const fim = new Date(`${dia}T23:59:59-03:00`).toISOString();
  const consultas = [
    admin.from("publicacoes_historico").select("id", { count: "exact", head: true }).eq("account_id", accountId).eq("dia", dia),
    admin.from("publish_log").select("id", { count: "exact", head: true }).eq("account_id", accountId).eq("scheduled_for", dia).eq("status", "success"),
    admin.from("story_ciclo_posts").select("id", { count: "exact", head: true }).eq("account_id", accountId).eq("status", "success").gte("published_at", inicio).lte("published_at", fim),
    admin.from("story_posts").select("id", { count: "exact", head: true }).eq("account_id", accountId).eq("status", "success").gte("published_at", inicio).lte("published_at", fim),
    admin.from("story_unico_posts").select("id", { count: "exact", head: true }).eq("account_id", accountId).eq("status", "success").gte("published_at", inicio).lte("published_at", fim),
    admin.from("feed_post_accounts").select("id", { count: "exact", head: true }).eq("account_id", accountId).eq("status", "success").gte("published_at", inicio).lte("published_at", fim),
  ];
  try {
    const resultados = await Promise.all(consultas);
    if (resultados.some((r) => r.error)) return false;
    return resultados.some((r) => (r.count ?? 0) > 0);
  } catch {
    return false;
  }
}

export async function executarStoryWeather(admin: Admin) {
  const { dataISO, horaMinuto } = agoraEmSaoPaulo();
  const agoraMin = minutos(horaMinuto);

  const { data: configs, error } = await admin
    .from("story_weather_config")
    .select("*, accounts(*)")
    .eq("ativo", true)
    .not("latitude", "is", null)
    .not("longitude", "is", null);
  if (error) return { erro: error.message };

  const lista = ((configs ?? []) as Config[]).filter((c) => c.accounts?.is_active);
  const fechados = await exigirDiasFechados(admin, [dataISO]);
  const resultados: Record<string, string> = {};

  for (const cfg of lista) {
    const conta = cfg.accounts;
    const chave = conta.name;
    try {
      if (agoraMin < minutos(cfg.janela_inicio) || agoraMin > minutos(cfg.janela_fim)) {
        resultados[chave] = "fora_da_janela";
        if (cfg.chuva_confirmacoes !== 0 || cfg.frio_confirmacoes !== 0) {
          await admin.from("story_weather_config").update({ chuva_confirmacoes: 0, frio_confirmacoes: 0, chuva_desde: null, chuva_horas: [] }).eq("account_id", cfg.account_id);
        }
        continue;
      }
      if (fechados.has(chaveDiaFechado(conta.id, dataISO))) {
        resultados[chave] = "dia_fechado";
        continue;
      }
      if (cfg.ultima_checagem && Date.now() - new Date(cfg.ultima_checagem).getTime() < INTERVALO_CHECAGEM_MS) {
        resultados[chave] = "checou_ha_pouco";
        continue;
      }

      let leitura: Leitura;
      try {
        leitura = await lerPrevisao(Number(cfg.latitude), Number(cfg.longitude));
      } catch (err) {
        // Sem previsão confiável = não publica nada e zera a confirmação.
        const msg = err instanceof Error ? err.message : "Erro ao ler a previsão.";
        await admin
          .from("story_weather_config")
          .update({ chuva_confirmacoes: 0, frio_confirmacoes: 0, chuva_desde: null, chuva_horas: [], ultima_checagem: new Date().toISOString(), ultima_leitura: { erro: msg } })
          .eq("account_id", cfg.account_id);
        resultados[chave] = "sem_previsao";
        continue;
      }

      // Chuva: só vale como "positiva" a leitura que indica chuva agora;
      // qualquer leitura sem chuva zera a sequência.
      const chovendo = cfg.chuva_ativa && indicaChuva(leitura);
      const confirmacoes = chovendo ? cfg.chuva_confirmacoes + 1 : 0;
      const chuvaDesde = chovendo ? cfg.chuva_desde ?? new Date().toISOString() : null;
      const horasComChuva = chovendo ? Array.from(new Set([...(cfg.chuva_horas ?? []), leitura.hora_prevista])) : [];
      const fazFrio = cfg.frio_ativo && indicaFrio(leitura, cfg.frio_graus);
      const confirmacoesFrio = fazFrio ? cfg.frio_confirmacoes + 1 : 0;
      await admin
        .from("story_weather_config")
        .update({
          chuva_confirmacoes: confirmacoes,
          chuva_desde: chuvaDesde,
          chuva_horas: horasComChuva,
          frio_confirmacoes: confirmacoesFrio,
          ultima_checagem: new Date().toISOString(),
          ultima_leitura: leitura,
        })
        .eq("account_id", cfg.account_id);

      const chuvaSustentada =
        chovendo &&
        confirmacoes >= CHUVA_MIN_LEITURAS &&
        !!chuvaDesde &&
        Date.now() - new Date(chuvaDesde).getTime() >= CHUVA_MIN_MINUTOS * 60_000 &&
        horasComChuva.length >= CHUVA_MIN_HORAS_DIFERENTES &&
        chuvaVaiContinuar(leitura);

      if (cfg.chuva_ativa && chuvaSustentada) {
        resultados[chave] = `chuva:${await tentarPublicar(admin, conta, cfg, "chuva", dataISO, leitura)}`;
      } else if (cfg.calor_ativo && indicaCalor(leitura, cfg.calor_graus)) {
        resultados[chave] = `calor:${await tentarPublicar(admin, conta, cfg, "calor", dataISO, leitura)}`;
      } else if (cfg.frio_ativo && confirmacoesFrio >= 2) {
        resultados[chave] = `frio:${await tentarPublicar(admin, conta, cfg, "frio", dataISO, leitura)}`;
      } else {
        resultados[chave] = chovendo || fazFrio ? "aguardando_confirmacao" : "sem_gatilho";
      }
    } catch (err) {
      resultados[chave] = `erro:${err instanceof Error ? err.message : "desconhecido"}`;
    }
  }

  return { dataISO, resultados };
}

async function tentarPublicar(
  admin: Admin,
  conta: Account,
  cfg: Config,
  tipo: "chuva" | "calor" | "frio",
  dia: string,
  leitura: Leitura
): Promise<string> {
  if (!(await contaPublicouHoje(admin, conta.id, dia))) return "sem_publicacao_hoje";

  const { data: doDia } = await admin
    .from("story_weather_posts")
    .select("tipo, seq, status, created_at")
    .eq("account_id", conta.id)
    .eq("dia", dia);
  const todos = (doDia ?? []) as { tipo: string; seq: number; status: string; created_at: string }[];

  // Regra do Victor: chuva, calor e frio nunca saem no mesmo dia. Se outro
  // tipo já publicou (ou está publicando) hoje, este não sai.
  if (todos.some((r) => r.tipo !== tipo && r.status !== "error")) return "outro_tipo_ja_publicou";

  const registros = todos.filter((r) => r.tipo === tipo);

  const ocupados = registros.filter((r) => r.status !== "error");
  const erros = registros.filter((r) => r.status === "error").length;
  const limite = tipo === "chuva" ? cfg.max_chuva_por_dia : 1;
  if (ocupados.length >= limite) return "limite_do_dia";
  if (erros >= MAX_ERROS_POR_DIA) return "muitos_erros";
  if (tipo === "chuva" && ocupados.some((r) => Date.now() - new Date(r.created_at).getTime() < INTERVALO_ENTRE_CHUVAS_MS)) {
    return "aguardando_intervalo";
  }

  const item = await escolherItem(admin, conta.id, tipo);
  if (!item) return "sem_arte";

  // Trava: só uma execução consegue (conta, tipo, dia, seq).
  const seq = Math.max(0, ...registros.map((r) => r.seq)) + 1;
  const { data: reivindicado, error: erroTrava } = await admin
    .from("story_weather_posts")
    .insert({ account_id: conta.id, tipo, dia, seq, status: "publishing", item_id: item.id, leitura })
    .select("id")
    .single();
  if (erroTrava || !reivindicado) return "ja_reivindicado";

  try {
    const igMediaId = await publicarStory({
      igUserId: conta.ig_user_id,
      pageAccessToken: conta.page_access_token,
      mediaUrl: item.media_url,
      mediaType: item.media_type,
    });
    await admin
      .from("story_weather_posts")
      .update({ status: "success", ig_media_id: igMediaId, published_at: new Date().toISOString() })
      .eq("id", reivindicado.id);
    await admin.from("story_weather_itens").update({ usado_em: new Date().toISOString() }).eq("id", item.id);
    await crossPostStoryFacebook(admin, {
      conta,
      origem: "story_engine",
      refId: reivindicado.id,
      dia,
      mediaUrl: item.media_url,
      mediaType: item.media_type,
    });
    return "publicado";
  } catch (err) {
    const msg = err instanceof MetaApiError || err instanceof Error ? err.message : "Erro desconhecido";
    await admin.from("story_weather_posts").update({ status: "error", error_message: msg }).eq("id", reivindicado.id);
    if (erros + 1 >= MAX_ERROS_POR_DIA) {
      await enviarEmail({
        assunto: `Erro ao publicar Story Weather — ${conta.name}`,
        corpo: `A conta "${conta.name}" falhou ${MAX_ERROS_POR_DIA} vezes hoje ao publicar o Story Weather (${tipo}).\n\nÚltimo erro: ${msg}\n\nO Story Weather não vai tentar mais hoje nessa conta.`,
      });
    }
    return "erro";
  }
}

// ---------- Disparo manual ("Disparar agora") ----------
// Publica AGORA um Story do tipo pedido, escolhendo a arte há mais tempo sem
// uso. Ignora a previsão do tempo e a janela de horário (é uma decisão do
// Victor), mas NÃO passa por cima de:
//  - conta pausada ou dia fechado;
//  - a regra anti-repetição: se qualquer Story Weather já saiu (ou está
//    saindo) nas últimas 3 horas, não dispara outro — mesmo que continue
//    chovendo. O disparo manual grava o registro igual ao automático, então
//    o robô também respeita ele (limite do dia, 3h entre chuvas, um tipo por dia).
export type ResultadoDisparo = { ok: true; tipo: string } | { ok: false; erro: string; status: number };

export async function dispararStoryWeatherManual(admin: Admin, accountId: string, tipo: "chuva" | "calor" | "frio"): Promise<ResultadoDisparo> {
  const { data: conta } = await admin.from("accounts").select("*").eq("id", accountId).maybeSingle();
  if (!conta) return { ok: false, erro: "Conta não encontrada.", status: 404 };
  if (!conta.is_active) return { ok: false, erro: "Essa conta está pausada.", status: 409 };

  const { dataISO } = agoraEmSaoPaulo();
  const fechados = await exigirDiasFechados(admin, [dataISO]).catch(() => null);
  if (!fechados) return { ok: false, erro: "Não consegui conferir os dias fechados. Tente de novo.", status: 500 };
  if (fechados.has(chaveDiaFechado(conta.id, dataISO))) return { ok: false, erro: "Hoje está marcado como dia fechado nessa conta.", status: 409 };

  // Anti-repetição: olha os últimos registros (qualquer tipo, qualquer dia).
  const { data: recentes, error: erroLeitura } = await admin
    .from("story_weather_posts")
    .select("tipo, status, created_at")
    .eq("account_id", accountId)
    .neq("status", "error")
    .order("created_at", { ascending: false })
    .limit(5);
  if (erroLeitura) return { ok: false, erro: "Não consegui conferir os disparos anteriores. Tente de novo.", status: 500 };
  const ultimo = ((recentes ?? []) as { tipo: string; status: string; created_at: string }[])[0];
  if (ultimo && Date.now() - new Date(ultimo.created_at).getTime() < INTERVALO_ENTRE_CHUVAS_MS) {
    const hora = new Date(ultimo.created_at).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
    const livre = new Date(new Date(ultimo.created_at).getTime() + INTERVALO_ENTRE_CHUVAS_MS).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
    return { ok: false, erro: `Já saiu um Story Weather às ${hora}. Só dá pra disparar outro depois das ${livre}.`, status: 409 };
  }

  const item = await escolherItem(admin, accountId, tipo);
  if (!item) return { ok: false, erro: `Não há arte de ${tipo} disponível (suba uma arte primeiro).`, status: 409 };

  const { data: doTipo } = await admin.from("story_weather_posts").select("seq").eq("account_id", accountId).eq("tipo", tipo).eq("dia", dataISO);
  const seq = Math.max(0, ...((doTipo ?? []) as { seq: number }[]).map((r) => r.seq)) + 1;
  const { data: reivindicado, error: erroTrava } = await admin
    .from("story_weather_posts")
    .insert({ account_id: accountId, tipo, dia: dataISO, seq, status: "publishing", item_id: item.id, leitura: { manual: true } })
    .select("id")
    .single();
  if (erroTrava || !reivindicado) return { ok: false, erro: "Outro disparo já está em andamento. Aguarde um instante.", status: 409 };

  try {
    const igMediaId = await publicarStory({
      igUserId: conta.ig_user_id,
      pageAccessToken: conta.page_access_token,
      mediaUrl: item.media_url,
      mediaType: item.media_type,
    });
    await admin
      .from("story_weather_posts")
      .update({ status: "success", ig_media_id: igMediaId, published_at: new Date().toISOString() })
      .eq("id", reivindicado.id);
    await admin.from("story_weather_itens").update({ usado_em: new Date().toISOString() }).eq("id", item.id);
    await crossPostStoryFacebook(admin, {
      conta: conta as Account,
      origem: "story_engine",
      refId: reivindicado.id,
      dia: dataISO,
      mediaUrl: item.media_url,
      mediaType: item.media_type,
    });
    return { ok: true, tipo };
  } catch (err) {
    const msg = err instanceof MetaApiError || err instanceof Error ? err.message : "Erro desconhecido";
    await admin.from("story_weather_posts").update({ status: "error", error_message: msg }).eq("id", reivindicado.id);
    return { ok: false, erro: `O Instagram recusou o Story: ${msg}`, status: 502 };
  }
}
