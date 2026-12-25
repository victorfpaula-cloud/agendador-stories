import type { createAdminClient } from "@/lib/supabase/admin";
import { explicarErro } from "@/lib/explicarErro";
import { urlMiniatura } from "@/lib/miniatura";
import { valeNoDia } from "@/lib/periodo";
import { MENSAGEM_DIA_FECHADO, carregarDiasFechados, chaveDiaFechado, dataEmSaoPaulo } from "@/lib/diasFechados";

// "Linha do dia": junta, num formato só, tudo o que uma conta (ou todas) tem
// agendado ou já publicou num dia — semana fixa, Story Engine, datas especiais,
// feed e Stories do clima. É SÓ LEITURA: nada aqui escreve no banco nem fala com
// o Instagram. Usado nas telas Hoje, Resumo da conta e Calendário.

type Admin = ReturnType<typeof createAdminClient>;

export type StatusItem = "publicado" | "agendado" | "erro" | "pausado" | "fechado";
export type OrigemItem = "semana" | "engine" | "unico" | "feed" | "clima";

export type ItemDoDia = {
  chave: string;
  dia: string; // AAAA-MM-DD (São Paulo)
  hora: string; // HH:MM
  minutos: number;
  contaId: string;
  origem: OrigemItem;
  titulo: string;
  detalhe: string | null;
  status: StatusItem;
  erro: string | null;
  // Story de data especial que sai mesmo com o dia fechado.
  ignoraDiaFechado?: boolean;
  // Link do arquivo, quando ainda existe (some depois de publicar em alguns tipos).
  midiaUrl?: string | null;
  // Endereço da miniatura para as telas; nulo = a arte ainda não foi escolhida.
  miniatura?: string | null;
  ehVideo?: boolean;
  // Ids para agir sobre o item (usados pela API de agentes).
  ref?: Record<string, string>;
};

export const ROTULO_ORIGEM: Record<OrigemItem, string> = {
  semana: "Semana fixa",
  engine: "Story Engine",
  unico: "Data especial",
  feed: "Feed",
  clima: "Clima",
};

// Em Story Engine e Feed o título diz qual é (categoria, legenda). Nos outros ele já
// é o nome da origem: "Data especial · Story de data especial" repetia a mesma coisa.
export function origemETitulo(origem: OrigemItem, titulo: string): string {
  const rotulo = ROTULO_ORIGEM[origem];
  return (origem === "engine" || origem === "feed") && titulo !== rotulo ? `${rotulo} · ${titulo}` : titulo;
}

// Endereço da tela onde se mexe em cada item, já apontando para ele.
export function telaDoItem(contaId: string, origem: OrigemItem, ref: Record<string, string> = {}): string {
  const base = `/contas/${contaId}`;
  switch (origem) {
    case "semana":
      return `${base}/stories/semana${ref.slot_id ? `#slot-${ref.slot_id}` : ""}`;
    case "engine":
      return `${base}/stories/engine${ref.categoria_id ? `?abrir=${ref.categoria_id}` : ""}`;
    case "unico":
      return `${base}/stories/datas${ref.grupo_id ? `#grupo-${ref.grupo_id}` : ""}`;
    case "feed":
      return `${base}/feed${ref.post_id ? `#post-${ref.post_id}` : ""}`;
    case "clima":
      return `${base}/stories/clima`;
  }
}

// ---------- datas (sempre São Paulo, sem horário de verão) ----------

// Dia da semana ISO (1 = segunda ... 7 = domingo) de uma data AAAA-MM-DD.
export function diaSemanaIsoDe(dataISO: string): number {
  const js = new Date(`${dataISO}T12:00:00Z`).getUTCDay();
  return js === 0 ? 7 : js;
}

export function somarDias(dataISO: string, n: number): string {
  const d = new Date(`${dataISO}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// "14/12" a partir de AAAA-MM-DD.
export function dataCurta(dataISO: string): string {
  const [, m, d] = dataISO.split("-");
  return `${d}/${m}`;
}

function horaSP(iso: string): string {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
}

function minutosDe(hhmm: string): number {
  const [h, m] = hhmm.split(":");
  return Number(h) * 60 + Number(m);
}

function limitesDoDia(dataISO: string): { inicio: string; fim: string } {
  return {
    inicio: new Date(`${dataISO}T00:00:00-03:00`).toISOString(),
    fim: new Date(`${dataISO}T23:59:59.999-03:00`).toISOString(),
  };
}

const ROTULO_MIDIA: Record<string, string> = { IMAGE: "Foto", VIDEO: "Vídeo", REELS: "Reels", CAROUSEL: "Carrossel" };

function resumoLegenda(legenda: string | null | undefined, tipo: string): string {
  const base = (legenda ?? "").replace(/\s+/g, " ").trim();
  if (!base) return ROTULO_MIDIA[tipo] ?? "Publicação";
  // A tela corta em duas linhas; aqui só evita mandar uma legenda inteira.
  return base.length > 140 ? base.slice(0, 140).trimEnd() + "…" : base;
}

// ---------- consulta ----------

type Linha = Record<string, any>;

// Miniatura da primeira mídia de um post do feed (a capa, no carrossel).
function primeiraMidia(post: Linha): string | null {
  const midias = [...((post.feed_post_media ?? []) as { id: string; position: number }[])].sort((a, b) => a.position - b.position);
  return midias[0] ? urlMiniatura("feed", midias[0].id) : null;
}

export async function buscarLinhaDoDia(admin: Admin, opcoes: { dia: string; contaId?: string }): Promise<{ itens: ItemDoDia[]; falhou: boolean }> {
  const { dia, contaId } = opcoes;
  const dow = diaSemanaIsoDe(dia);
  const { inicio, fim } = limitesDoDia(dia);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const filtraConta = (q: any, coluna = "account_id") => (contaId ? q.eq(coluna, contaId) : q);

  const [contasR, slotsR, logsR, horariosR, categoriasR, postsCicloR, unicosR, feedR, climaR, fechados] = await Promise.all([
    filtraConta(admin.from("accounts").select("id, name, is_active"), "id"),
    filtraConta(admin.from("schedule_slots").select("id, account_id, time_of_day, media_type, media_url").eq("day_of_week", dow).eq("is_active", true)),
    filtraConta(admin.from("publish_log").select("slot_id, account_id, status, error_message").eq("scheduled_for", dia)),
    admin.from("story_ciclo_horario").select("id, category_id, horario, is_active"),
    filtraConta(admin.from("story_ciclo_categoria").select("id, account_id, nome, dias_semana, ativa, valida_de, valida_ate")),
    filtraConta(admin.from("story_ciclo_posts").select("id, account_id, category_id, horario_id, status, scheduled_at, error_message, media_url, media_type").eq("dia", dia)),
    filtraConta(admin.from("story_unico_posts").select("id, grupo_id, account_id, scheduled_at, status, error_message, ignora_dia_fechado, media_url, media_type").eq("dia", dia)),
    admin
      .from("feed_posts")
      .select("id, caption, media_type, scheduled_at, feed_post_media(id, position), feed_post_accounts(id, account_id, status, error_message)")
      .gte("scheduled_at", inicio)
      .lte("scheduled_at", fim),
    filtraConta(admin.from("story_weather_posts").select("id, account_id, tipo, item_id, status, error_message, created_at, published_at").eq("dia", dia)),
    carregarDiasFechados(admin, [dia]),
  ]);

  // Se alguma consulta falhar, a tela avisa em vez de fingir que não há nada agendado.
  const falhou = [contasR, slotsR, logsR, horariosR, categoriasR, postsCicloR, unicosR, feedR, climaR].some((r) => !!r.error);

  const contas = new Map<string, { nome: string; ativa: boolean }>();
  for (const c of (contasR.data ?? []) as Linha[]) contas.set(c.id, { nome: c.name, ativa: !!c.is_active });
  const contaConhecida = (id: string) => contas.has(id);

  const itens: ItemDoDia[] = [];

  // 1) Semana fixa
  const logPorSlot = new Map<string, Linha>();
  for (const l of (logsR.data ?? []) as Linha[]) if (l.slot_id) logPorSlot.set(l.slot_id, l);
  for (const s of (slotsR.data ?? []) as Linha[]) {
    if (!contaConhecida(s.account_id)) continue;
    const log = logPorSlot.get(s.id);
    const hora = String(s.time_of_day).slice(0, 5);
    itens.push({
      chave: `semana-${s.id}`,
      ref: { slot_id: s.id },
      dia,
      hora,
      minutos: minutosDe(hora),
      contaId: s.account_id,
      origem: "semana",
      titulo: s.media_type === "VIDEO" ? "Vídeo da semana fixa" : "Story da semana fixa",
      detalhe: null,
      midiaUrl: s.media_url ?? null,
      miniatura: urlMiniatura("semana", s.id, s.media_url),
      ehVideo: s.media_type === "VIDEO",
      status: log?.status === "success" ? "publicado" : log?.status === "error" ? "erro" : "agendado",
      erro: log?.status === "error" ? (log.error_message ?? null) : null,
    });
  }

  // 2) Story Engine: o que já existe (posts do dia) + o que ainda vai ser gerado
  // (horário ativo de categoria ativa que bate com o dia da semana).
  const categorias = new Map<string, Linha>();
  for (const c of (categoriasR.data ?? []) as Linha[]) categorias.set(c.id, c);
  const postPorHorario = new Map<string, Linha>();
  const postsCiclo = (postsCicloR.data ?? []) as Linha[];
  for (const p of postsCiclo) if (p.horario_id) postPorHorario.set(p.horario_id, p);

  const statusCiclo = (p: Linha): StatusItem =>
    p.status === "success" ? "publicado" : p.status === "error" ? (p.error_message === MENSAGEM_DIA_FECHADO ? "fechado" : "erro") : "agendado";

  const horariosVirtuais = new Set<string>();
  for (const h of (horariosR.data ?? []) as Linha[]) {
    const cat = categorias.get(h.category_id);
    if (!cat || !h.is_active || !cat.ativa || !contaConhecida(cat.account_id)) continue;
    if (!(cat.dias_semana as number[]).includes(dow) || !valeNoDia(cat, dia)) continue;
    horariosVirtuais.add(h.id);
    const hora = String(h.horario).slice(0, 5);
    const post = postPorHorario.get(h.id);
    itens.push({
      chave: `engine-${h.id}`,
      ref: { categoria_id: h.category_id, horario_id: h.id },
      dia,
      hora: post?.scheduled_at ? horaSP(post.scheduled_at) : hora,
      minutos: minutosDe(post?.scheduled_at ? horaSP(post.scheduled_at) : hora),
      contaId: cat.account_id,
      origem: "engine",
      titulo: cat.nome,
      detalhe: null,
      midiaUrl: post?.media_url ?? null,
      miniatura: post ? urlMiniatura("engine", post.id, post.media_url) : null,
      ehVideo: post?.media_type === "VIDEO",
      status: post ? statusCiclo(post) : "agendado",
      erro: post?.status === "error" && post.error_message !== MENSAGEM_DIA_FECHADO ? (post.error_message ?? null) : null,
    });
  }
  // Posts do dia cujo horário foi removido/pausado depois: continuam aparecendo.
  for (const p of postsCiclo) {
    if (p.horario_id && horariosVirtuais.has(p.horario_id)) continue;
    if (!contaConhecida(p.account_id)) continue;
    const hora = p.scheduled_at ? horaSP(p.scheduled_at) : "00:00";
    itens.push({
      chave: `engine-post-${p.id}`,
      ref: { categoria_id: p.category_id },
      dia,
      hora,
      minutos: minutosDe(hora),
      contaId: p.account_id,
      origem: "engine",
      titulo: categorias.get(p.category_id)?.nome ?? "Story Engine",
      midiaUrl: p.media_url ?? null,
      miniatura: urlMiniatura("engine", p.id, p.media_url),
      ehVideo: p.media_type === "VIDEO",
      detalhe: null,
      status: statusCiclo(p),
      erro: p.status === "error" && p.error_message !== MENSAGEM_DIA_FECHADO ? (p.error_message ?? null) : null,
    });
  }

  // 3) Datas especiais (Agendamento Único)
  for (const u of (unicosR.data ?? []) as Linha[]) {
    if (!contaConhecida(u.account_id)) continue;
    const hora = horaSP(u.scheduled_at);
    itens.push({
      chave: `unico-${u.id}`,
      ref: { grupo_id: u.grupo_id },
      dia,
      hora,
      minutos: minutosDe(hora),
      contaId: u.account_id,
      origem: "unico",
      titulo: "Story de data especial",
      detalhe: u.ignora_dia_fechado ? "Sai mesmo com o dia fechado" : null,
      ignoraDiaFechado: !!u.ignora_dia_fechado,
      midiaUrl: u.media_url ?? null,
      miniatura: urlMiniatura("unico", u.id, u.media_url),
      ehVideo: u.media_type === "VIDEO",
      status: u.status === "success" ? "publicado" : u.status === "error" ? (u.error_message === MENSAGEM_DIA_FECHADO ? "fechado" : "erro") : "agendado",
      erro: u.status === "error" && u.error_message !== MENSAGEM_DIA_FECHADO ? (u.error_message ?? null) : null,
    });
  }

  // 4) Feed (uma linha por conta-alvo)
  for (const f of (feedR.data ?? []) as Linha[]) {
    const hora = horaSP(f.scheduled_at);
    const capa = primeiraMidia(f);
    for (const fa of (f.feed_post_accounts ?? []) as Linha[]) {
      if (contaId && fa.account_id !== contaId) continue;
      if (!contaConhecida(fa.account_id)) continue;
      itens.push({
        chave: `feed-${f.id}-${fa.id}`,
        ref: { post_id: f.id },
        dia,
        hora,
        minutos: minutosDe(hora),
        contaId: fa.account_id,
        origem: "feed",
        titulo: resumoLegenda(f.caption, f.media_type),
        detalhe: ROTULO_MIDIA[f.media_type] ?? null,
        miniatura: capa,
        ehVideo: f.media_type === "REELS" || f.media_type === "VIDEO",
        status: fa.status === "success" ? "publicado" : fa.status === "error" ? "erro" : "agendado",
        erro: fa.status === "error" ? (fa.error_message ?? null) : null,
      });
    }
  }

  // 5) Stories do clima (só existem depois de publicados/tentados)
  for (const w of (climaR.data ?? []) as Linha[]) {
    if (!contaConhecida(w.account_id)) continue;
    const quando = w.published_at ?? w.created_at;
    const hora = horaSP(quando);
    const nomeTipo = ({ chuva: "chuva", calor: "calor", frio: "frio" } as Record<string, string>)[w.tipo] ?? w.tipo;
    itens.push({
      chave: `clima-${w.id}`,
      dia,
      hora,
      minutos: minutosDe(hora),
      contaId: w.account_id,
      origem: "clima",
      titulo: `Story do clima (${nomeTipo})`,
      detalhe: null,
      miniatura: w.item_id ? urlMiniatura("clima", w.item_id) : null,
      status: w.status === "success" ? "publicado" : w.status === "error" ? "erro" : "agendado",
      erro: w.status === "error" ? (w.error_message ?? null) : null,
    });
  }

  // Conta pausada / dia fechado: o que ainda ia sair não vai sair.
  for (const item of itens) {
    if (item.status !== "agendado") continue;
    if (fechados.has(chaveDiaFechado(item.contaId, dia)) && !item.ignoraDiaFechado) item.status = "fechado";
    else if (contas.get(item.contaId)?.ativa === false) item.status = "pausado";
  }

  itens.sort((a, b) => a.minutos - b.minutos || (contas.get(a.contaId)?.nome ?? "").localeCompare(contas.get(b.contaId)?.nome ?? "", "pt-BR"));
  return { itens, falhou };
}

// ---------- "Precisa de você": erros recentes de contas ativas ----------

export type ItemDeAtencao = {
  chave: string;
  contaId: string;
  dia: string;
  hora: string;
  origem: OrigemItem;
  titulo: string;
  erro: string;
  miniatura: string | null;
  // Ids para levar direto ao conserto (slot_id, categoria_id, grupo_id ou post_id).
  ref: Record<string, string>;
  // Feed e data especial que ainda têm o arquivo: dá para mandar de novo.
  podeTentar: boolean;
  // A conexão da conta caiu, mas já foi renovada depois desta falha.
  conexaoRenovada: boolean;
};

const ERROS_ESPERADOS = ["Conta está pausada", MENSAGEM_DIA_FECHADO];
export const ehErroEsperado = (msg: string | null | undefined) => !msg || ERROS_ESPERADOS.some((e) => msg.startsWith(e));

export type ConexaoCaida = { contaId: string; erro: string };

export async function buscarAtencao(admin: Admin, hoje: string): Promise<{ lista: ItemDeAtencao[]; conexoes: ConexaoCaida[]; falhou: boolean }> {
  const ontem = somarDias(hoje, -1);
  const desdeFeed = new Date(Date.now() - 48 * 3_600_000).toISOString();

  const [contasR, logsR, ciclosR, unicosR, feedR, slotsR, categoriasR] = await Promise.all([
    admin.from("accounts").select("id, is_active, token_obtained_at, conexao_erro"),
    admin.from("publish_log").select("slot_id, account_id, scheduled_for, status, error_message").eq("status", "error").gte("scheduled_for", ontem),
    admin.from("story_ciclo_posts").select("id, account_id, category_id, dia, scheduled_at, error_message, media_url").eq("status", "error").gte("dia", ontem),
    admin.from("story_unico_posts").select("id, grupo_id, account_id, dia, scheduled_at, error_message, media_url").eq("status", "error").gte("dia", ontem),
    admin
      .from("feed_posts")
      .select("id, caption, media_type, scheduled_at, feed_post_media(id, position, media_url), feed_post_accounts(id, account_id, status, error_message)")
      .gte("scheduled_at", desdeFeed),
    admin.from("schedule_slots").select("id, time_of_day, media_url"),
    admin.from("story_ciclo_categoria").select("id, nome"),
  ]);

  const falhou = [contasR, logsR, ciclosR, unicosR, feedR, slotsR, categoriasR].some((r) => !!r.error);
  const ativa = new Set(((contasR.data ?? []) as Linha[]).filter((c) => c.is_active).map((c) => c.id as string));
  const slots = new Map(((slotsR.data ?? []) as Linha[]).map((s) => [s.id as string, s]));
  const nomeCategoria = new Map(((categoriasR.data ?? []) as Linha[]).map((c) => [c.id as string, c.nome as string]));

  const lista: Omit<ItemDeAtencao, "conexaoRenovada">[] = [];

  for (const l of (logsR.data ?? []) as Linha[]) {
    if (!ativa.has(l.account_id) || ehErroEsperado(l.error_message)) continue;
    const slot = slots.get(l.slot_id);
    lista.push({
      chave: `log-${l.slot_id}-${l.scheduled_for}`,
      contaId: l.account_id,
      dia: l.scheduled_for,
      hora: slot ? String(slot.time_of_day).slice(0, 5) : "--:--",
      origem: "semana",
      titulo: "Story da semana fixa",
      erro: l.error_message ?? "Erro ao publicar.",
      miniatura: slot ? urlMiniatura("semana", slot.id, slot.media_url) : null,
      ref: slot ? { slot_id: slot.id } : {},
      podeTentar: false,
    });
  }
  for (const p of (ciclosR.data ?? []) as Linha[]) {
    if (!ativa.has(p.account_id) || ehErroEsperado(p.error_message)) continue;
    lista.push({
      chave: `ciclo-${p.id}`,
      contaId: p.account_id,
      dia: p.dia,
      hora: p.scheduled_at ? horaSP(p.scheduled_at) : "--:--",
      origem: "engine",
      titulo: nomeCategoria.get(p.category_id) ?? "Story Engine",
      erro: p.error_message ?? "Erro ao publicar.",
      miniatura: urlMiniatura("engine", p.id, p.media_url),
      ref: { categoria_id: p.category_id },
      podeTentar: false,
    });
  }
  for (const u of (unicosR.data ?? []) as Linha[]) {
    if (!ativa.has(u.account_id) || ehErroEsperado(u.error_message)) continue;
    lista.push({
      chave: `unico-${u.id}`,
      contaId: u.account_id,
      dia: u.dia,
      hora: u.scheduled_at ? horaSP(u.scheduled_at) : "--:--",
      origem: "unico",
      titulo: "Story de data especial",
      erro: u.error_message ?? "Erro ao publicar.",
      miniatura: urlMiniatura("unico", u.id, u.media_url),
      ref: { grupo_id: u.grupo_id },
      podeTentar: !!u.media_url,
    });
  }
  for (const f of (feedR.data ?? []) as Linha[]) {
    for (const fa of (f.feed_post_accounts ?? []) as Linha[]) {
      if (fa.status !== "error" || !ativa.has(fa.account_id) || ehErroEsperado(fa.error_message)) continue;
      lista.push({
        chave: `feed-${f.id}-${fa.id}`,
        contaId: fa.account_id,
        dia: dataEmSaoPaulo(f.scheduled_at),
        hora: horaSP(f.scheduled_at),
        origem: "feed",
        titulo: resumoLegenda(f.caption, f.media_type),
        erro: fa.error_message ?? "Erro ao publicar.",
        miniatura: primeiraMidia(f),
        ref: { post_id: f.id },
        podeTentar: (f.feed_post_media ?? []).length > 0 && (f.feed_post_media as Linha[]).every((m) => m.media_url),
      });
    }
  }

  // Conexão que caiu e já foi renovada: não tem mais o que fazer pelos Stories que
  // falharam antes. Post do feed e data especial de hoje continuam na lista, porque dá
  // para mandar de novo.
  const renovada = new Map(((contasR.data ?? []) as Linha[]).map((c) => [c.id as string, Date.parse(c.token_obtained_at ?? "")]));
  const pendentes = lista.flatMap((a): ItemDeAtencao[] => {
    const falhouEm = Date.parse(`${a.dia}T${a.hora}:00-03:00`);
    const conexaoRenovada = explicarErro(a.erro)?.motivo === "token_ou_permissao" && (renovada.get(a.contaId) ?? NaN) > falhouEm;
    const aindaDa = a.podeTentar && (a.origem === "feed" || a.dia === hoje);
    return conexaoRenovada && !aindaDa ? [] : [{ ...a, conexaoRenovada }];
  });

  pendentes.sort((a, b) => (b.dia + b.hora).localeCompare(a.dia + a.hora));
  // A conferência diária pega a queda antes de qualquer Story falhar.
  const conexoes = ((contasR.data ?? []) as Linha[]).filter((c) => c.is_active && c.conexao_erro).map((c) => ({ contaId: c.id as string, erro: c.conexao_erro as string }));
  return { lista: pendentes.slice(0, 20), conexoes, falhou };
}
