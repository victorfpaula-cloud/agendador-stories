import type { createAdminClient } from "@/lib/supabase/admin";
import { agoraEmSaoPaulo, paraMinutos } from "@/lib/days";
import { buscarAtencao, buscarLinhaDoDia, ROTULO_ORIGEM, type ItemDoDia } from "@/lib/linhaDoDia";
import { buscarResultados, mesValido } from "@/lib/resultados";
import { listarMidiasRecentesInstagram } from "@/lib/meta";
import { MENSAGEM_DIA_FECHADO } from "@/lib/diasFechados";

// Consultas de LEITURA usadas pela API de agentes e pelo servidor MCP. Nada
// aqui escreve no banco nem fala com o Instagram. Só devolve dados já
// "limpos": nunca tokens, chaves ou segredos das contas.

type Admin = ReturnType<typeof createAdminClient>;

export class ErroDeUso extends Error {}

export const ehDia = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(new Date(`${d}T12:00:00Z`).getTime());
export const ehId = (d: unknown): d is string => typeof d === "string" && /^[0-9a-f-]{36}$/i.test(d);

// Traduz a mensagem crua de erro numa categoria + o que fazer. Heurística por
// texto; a mensagem original continua em `erro`.
export function classificarErro(msg: string | null | undefined): { motivo: string; o_que_fazer: string } | null {
  if (!msg) return null;
  const m = msg.toLowerCase();
  if (msg.startsWith(MENSAGEM_DIA_FECHADO) || m.includes("dia fechado")) return { motivo: "dia_fechado", o_que_fazer: "O dia estava fechado. Para sair mesmo assim, agende em Datas especiais com ignorar_dia_fechado=true." };
  if (m.includes("pausada")) return { motivo: "conta_pausada", o_que_fazer: "A conta estava pausada. Retome a conta e reagende." };
  if (m.includes("access token") || m.includes("oauth") || m.includes("session has expired") || m.includes("token") || m.includes("(#190)") || m.includes("(#10)") || m.includes("permission")) return { motivo: "token_ou_permissao", o_que_fazer: "A conexão com o Instagram expirou ou perdeu permissão. Use reconectar_conta; se não resolver, faça o login no Instagram de novo pelo app (Ajustes da conta)." };
  if (m.includes("rate limit") || m.includes("too many") || m.includes("(#4)") || m.includes("(#17)") || m.includes("(#32)") || m.includes("(#613)")) return { motivo: "limite_da_meta", o_que_fazer: "Limite de chamadas/publicações da Meta. Espere um pouco e reagende." };
  if (m.includes("image_url") || m.includes("video_url") || m.includes("media") || m.includes("aspect") || m.includes("format") || m.includes("mídia") || m.includes("arquivo") || m.includes("(#100)") || m.includes("2207")) return { motivo: "midia_recusada", o_que_fazer: "O Instagram recusou a mídia (formato, proporção, tamanho ou link). Troque a arte por outra e reagende." };
  if (m.includes("timeout") || m.includes("timed out") || m.includes("econn") || m.includes("fetch failed") || m.includes("503") || m.includes("502")) return { motivo: "instabilidade", o_que_fazer: "Falha de rede/instabilidade. Pode reagendar." };
  return { motivo: "outro", o_que_fazer: "Veja a mensagem em `erro`; se persistir, avise o Victor." };
}

function item(i: ItemDoDia, nomes: Map<string, string>) {
  return {
    hora: i.hora,
    conta_id: i.contaId,
    conta: nomes.get(i.contaId) ?? null,
    origem: ROTULO_ORIGEM[i.origem],
    titulo: i.titulo,
    detalhe: i.detalhe,
    status: i.status,
    erro: i.erro,
    erro_detalhado: classificarErro(i.erro),
    url_midia: i.midiaUrl ?? null,
    ...(i.ref ?? {}), // slot_id, horario_id, grupo_id ou post_id: serve nas ferramentas de editar/apagar
  };
}

export async function listarContas(admin: Admin) {
  const { data, error } = await admin.from("accounts").select("id, name, ig_username, is_active").order("name", { ascending: true });
  if (error) throw new Error("Não consegui ler as contas.");
  return {
    contas: (data ?? []).map((c: { id: string; name: string; ig_username: string | null; is_active: boolean }) => ({
      id: c.id, nome: c.name, usuario_instagram: c.ig_username, ativa: c.is_active,
    })),
  };
}

export async function nomesDasContas(admin: Admin) {
  const { data } = await admin.from("accounts").select("id, name");
  return new Map(((data ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name.trim()]));
}

// Linha do dia de todas as contas (ou de uma). dia = AAAA-MM-DD (padrão: hoje).
export async function verDia(admin: Admin, opcoes: { dia?: string; contaId?: string }) {
  const { dataISO, horaMinuto } = agoraEmSaoPaulo();
  const dia = opcoes.dia ?? dataISO;
  if (!ehDia(dia)) throw new ErroDeUso("Dia inválido. Use AAAA-MM-DD.");
  if (opcoes.contaId !== undefined && !ehId(opcoes.contaId)) throw new ErroDeUso("Conta inválida.");

  const [linha, nomes] = await Promise.all([buscarLinhaDoDia(admin, { dia, contaId: opcoes.contaId }), nomesDasContas(admin)]);
  if (opcoes.contaId && !nomes.has(opcoes.contaId)) throw new ErroDeUso("Conta não encontrada.");
  const itens = opcoes.contaId ? linha.itens : linha.itens.filter((i) => nomes.has(i.contaId));
  const contar = (s: string) => itens.filter((i) => i.status === s).length;

  const agora = paraMinutos(horaMinuto);
  const proximo = dia === dataISO ? itens.filter((i) => i.status === "agendado" && i.minutos >= agora).sort((a, b) => a.minutos - b.minutos)[0] : undefined;

  return {
    dia,
    resumo: { publicados: contar("publicado"), agendados: contar("agendado"), com_erro: contar("erro"), pausados: contar("pausado"), dia_fechado: contar("fechado") },
    proximo_a_sair: proximo ? { ...item(proximo, nomes), em_minutos: proximo.minutos - agora } : null,
    itens: itens.map((i) => item(i, nomes)),
    leitura_incompleta: linha.falhou,
  };
}

// Erros recentes que precisam de atenção (mesma lista do "Precisa de você").
export async function verErros(admin: Admin) {
  const { dataISO } = agoraEmSaoPaulo();
  const [at, nomes] = await Promise.all([buscarAtencao(admin, dataISO), nomesDasContas(admin)]);
  return {
    erros: at.lista.map((a) => ({ conta_id: a.contaId, conta: nomes.get(a.contaId) ?? null, dia: a.dia, hora: a.hora, origem: ROTULO_ORIGEM[a.origem], titulo: a.titulo, erro: a.erro, erro_detalhado: classificarErro(a.erro) })),
    leitura_incompleta: at.falhou,
  };
}

// Posts por conta no mês (AAAA-MM; padrão: mês atual).
export async function verResultados(admin: Admin, mes?: string) {
  const { dataISO } = agoraEmSaoPaulo();
  const mesAtual = dataISO.slice(0, 7);
  if (mes !== undefined && (!mesValido(mes) || mes > mesAtual)) throw new ErroDeUso("Mês inválido. Use AAAA-MM, até o mês atual.");
  const r = await buscarResultados(admin, mes ?? mesAtual, dataISO);
  return {
    mes: r.mes,
    de: r.inicio,
    ate: r.fim,
    total_postados: r.totalGeral,
    postados_hoje: r.hojeGeral,
    com_erro: r.errosGeral,
    contas: r.contas.map((c) => ({
      conta_id: c.id, conta: c.nome, usuario_instagram: c.usuario, ativa: c.ativa,
      postados_no_mes: c.total, postados_hoje: c.hoje, com_erro: c.erros,
      por_origem: { semana_fixa: c.porOrigem.semana, story_engine: c.porOrigem.engine, datas_especiais: c.porOrigem.unico, clima: c.porOrigem.clima, feed: c.porOrigem.feed, antigos: c.porOrigem.antigo },
      story_engine_artes_novas: c.artesNovas,
      story_engine_artes_total: c.artesTotal,
    })),
    observacao: "Erros do Story Engine e do Feed só ficam guardados para posts recentes; meses antes de 2026-10 podem estar incompletos.",
    leitura_incompleta: r.falhou,
  };
}

// Categorias do Story Engine de uma conta, com horários e estoque de artes.
export async function verStoryEngine(admin: Admin, contaId: string) {
  if (!ehId(contaId)) throw new ErroDeUso("Conta inválida.");
  const { data: cats, error } = await admin.from("story_ciclo_categoria").select("id, nome, ativa, dias_semana, valida_de, valida_ate, story_ciclo_horario(id, horario, is_active)").eq("account_id", contaId).order("created_at", { ascending: true });
  if (error) throw new Error("Não consegui ler o Story Engine.");
  const ids = (cats ?? []).map((c: { id: string }) => c.id);
  const cont = new Map<string, { total: number; novas: number }>();
  if (ids.length > 0) {
    const { data: itens } = await admin.from("story_ciclo_item").select("category_id, usado_em").in("category_id", ids);
    for (const i of (itens ?? []) as { category_id: string; usado_em: string | null }[]) {
      const c = cont.get(i.category_id) ?? { total: 0, novas: 0 };
      c.total += 1;
      if (!i.usado_em) c.novas += 1;
      cont.set(i.category_id, c);
    }
  }
  type Cat = { id: string; nome: string; ativa: boolean; dias_semana: number[]; valida_de: string | null; valida_ate: string | null; story_ciclo_horario: { id: string; horario: string; is_active: boolean }[] | null };
  return {
    conta_id: contaId,
    categorias: ((cats ?? []) as Cat[]).map((c) => ({
      id: c.id,
      nome: c.nome,
      ativa: c.ativa,
      dias_da_semana: c.dias_semana, // 1 = segunda ... 7 = domingo
      valida_de: c.valida_de, // período opcional, inclusivo; null = sem limite
      valida_ate: c.valida_ate,
      horarios: (c.story_ciclo_horario ?? []).filter((h) => h.is_active).map((h) => h.horario.slice(0, 5)).sort(),
      horarios_detalhe: (c.story_ciclo_horario ?? []).map((h) => ({ horario_id: h.id, horario: h.horario.slice(0, 5), ativo: h.is_active })).sort((a, b) => a.horario.localeCompare(b.horario)),
      artes_total: cont.get(c.id)?.total ?? 0,
      artes_novas: cont.get(c.id)?.novas ?? 0,
    })),
  };
}

// Configuração e últimos Stories do clima de uma conta.
export async function verClima(admin: Admin, contaId: string) {
  if (!ehId(contaId)) throw new ErroDeUso("Conta inválida.");
  const [cfg, posts, artes] = await Promise.all([
    admin.from("story_weather_config").select("ativo, cidade, chuva_ativa, calor_ativo, calor_graus, frio_ativo, frio_graus, janela_inicio, janela_fim, ultima_checagem, ultima_leitura").eq("account_id", contaId).maybeSingle(),
    admin.from("story_weather_posts").select("tipo, dia, status, error_message, published_at").eq("account_id", contaId).order("created_at", { ascending: false }).limit(10),
    admin.from("story_weather_itens").select("id, tipo, media_url, media_type, usado_em").eq("account_id", contaId).order("created_at", { ascending: true }),
  ]);
  if (cfg.error || posts.error || artes.error) throw new Error("Não consegui ler o clima.");
  const c = cfg.data as Record<string, unknown> | null;
  return {
    conta_id: contaId,
    configurado: !!c,
    config: c ? { ligado: c.ativo, cidade: c.cidade, chuva: c.chuva_ativa, calor: c.calor_ativo, calor_graus: c.calor_graus, frio: c.frio_ativo, frio_graus: c.frio_graus, janela: `${String(c.janela_inicio).slice(0, 5)}–${String(c.janela_fim).slice(0, 5)}`, ultima_checagem: c.ultima_checagem, ultima_leitura: c.ultima_leitura } : null,
    artes: ((artes.data ?? []) as { id: string; tipo: string; media_url: string; media_type: string; usado_em: string | null }[]).map((i) => ({ item_id: i.id, clima: i.tipo, tipo: i.media_type, url: i.media_url, usada_em: i.usado_em })),
    ultimos_stories: posts.data ?? [],
  };
}

// Artes (fotos/vídeos) de uma categoria do Story Engine, com a URL pública do
// arquivo original (a mesma que foi enviada), tipo e uso. Mais "descansadas"
// primeiro: nunca usadas, depois as usadas há mais tempo.
export async function verArtesStoryEngine(admin: Admin, categoriaId: string) {
  if (!ehId(categoriaId)) throw new ErroDeUso("Categoria inválida.");
  const { data: cat, error: e1 } = await admin.from("story_ciclo_categoria").select("id, nome, account_id").eq("id", categoriaId).maybeSingle();
  if (e1) throw new Error("Não consegui ler a categoria.");
  if (!cat) throw new ErroDeUso("Categoria não encontrada.");
  const [itens, conta] = await Promise.all([
    admin.from("story_ciclo_item").select("id, media_url, media_type, usado_em, vezes_usado, created_at").eq("category_id", categoriaId),
    admin.from("accounts").select("name").eq("id", cat.account_id).maybeSingle(),
  ]);
  if (itens.error) throw new Error("Não consegui ler as artes.");
  type Item = { id: string; media_url: string; media_type: string; usado_em: string | null; vezes_usado: number | null; created_at: string };
  const artes = ((itens.data ?? []) as Item[])
    .sort((a, b) => (a.usado_em ?? "").localeCompare(b.usado_em ?? "") || a.created_at.localeCompare(b.created_at))
    .map((i) => ({ id: i.id, tipo: i.media_type, url: i.media_url, ja_usada: !!i.usado_em, usada_em: i.usado_em, vezes_usada: i.vezes_usado ?? 0, criada_em: i.created_at }));
  return {
    categoria: { id: cat.id, nome: cat.nome, conta_id: cat.account_id, conta: (conta.data as { name: string } | null)?.name?.trim() ?? null },
    total: artes.length,
    artes,
    observacao: "usada_em = última vez que o Story Engine publicou a arte. Reaproveitar a arte em Datas especiais não altera esse registro.",
  };
}

// Stories de Datas especiais já agendados (e dos últimos 3 dias), agrupados por
// agendamento, com o id do grupo (usado em editar/apagar).
export async function verStoriesDatasEspeciais(admin: Admin, contaId: string) {
  if (!ehId(contaId)) throw new ErroDeUso("Conta inválida.");
  const { data, error } = await admin
    .from("story_unico_posts")
    .select("id, grupo_id, dia, scheduled_at, status, error_message, ignora_dia_fechado, media_url")
    .eq("account_id", contaId)
    .gte("scheduled_at", new Date(Date.now() - 3 * 86_400_000).toISOString())
    .order("scheduled_at", { ascending: true });
  if (error) throw new Error("Não consegui ler os Stories de datas especiais.");
  type L = { id: string; grupo_id: string; dia: string; scheduled_at: string; status: string; error_message: string | null; ignora_dia_fechado: boolean; media_url: string | null };
  const grupos = new Map<string, L[]>();
  for (const l of (data ?? []) as L[]) grupos.set(l.grupo_id, [...(grupos.get(l.grupo_id) ?? []), l]);
  const hora = (iso: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
  return {
    conta_id: contaId,
    agendamentos: Array.from(grupos.entries()).map(([grupo_id, ls]) => ({
      grupo_id,
      hora: hora(ls[0].scheduled_at),
      sai_mesmo_com_dia_fechado: ls.some((l) => l.ignora_dia_fechado),
      pode_editar: ls.some((l) => l.status === "pending"),
      url_midia: ls.find((l) => l.media_url)?.media_url ?? null,
      dias: ls.map((l) => ({ dia: l.dia, status: l.status, erro: l.error_message, erro_detalhado: classificarErro(l.error_message) })),
    })),
  };
}

// Últimos posts do feed de uma conta: o que está no Instagram agora (lido na
// Meta, só leitura) + o que o app publicou. Não lista Stories.
export async function verFeedRecente(admin: Admin, contaId: string, limite?: number) {
  if (!ehId(contaId)) throw new ErroDeUso("Conta inválida.");
  const n = Math.min(Math.max(Number(limite) || 12, 1), 30);
  const { data: conta, error } = await admin.from("accounts").select("id, name, ig_user_id, page_access_token").eq("id", contaId).maybeSingle();
  if (error) throw new Error("Não consegui ler a conta.");
  if (!conta) throw new ErroDeUso("Conta não encontrada.");

  let instagram: unknown[] = [];
  let aviso: string | null = null;
  try {
    const midias = await listarMidiasRecentesInstagram(conta.ig_user_id as string, conta.page_access_token as string, n);
    instagram = midias.map((m) => ({
      id: m.id,
      tipo: m.media_product_type === "REELS" ? "REELS" : m.media_type,
      legenda: m.caption ?? "",
      url_midia: m.media_url ?? null,
      miniatura: m.thumbnail_url ?? null,
      link: m.permalink ?? null,
      publicado_em: m.timestamp ?? null,
    }));
  } catch {
    aviso = "Não consegui ler o feed no Instagram agora (conexão expirada ou sem permissão de leitura). Veja do_app e, se preciso, use reconectar_conta.";
  }

  const { data: doApp } = await admin
    .from("feed_post_accounts")
    .select("published_at, status, feed_posts(caption, media_type)")
    .eq("account_id", contaId)
    .eq("status", "success")
    .order("published_at", { ascending: false })
    .limit(n);
  type P = { published_at: string | null; feed_posts: { caption: string | null; media_type: string } | { caption: string | null; media_type: string }[] | null };
  return {
    conta: { id: conta.id, nome: String(conta.name).trim() },
    do_instagram: instagram,
    aviso,
    do_app: ((doApp ?? []) as P[]).map((p) => {
      const f = Array.isArray(p.feed_posts) ? p.feed_posts[0] : p.feed_posts;
      return { publicado_em: p.published_at, tipo: f?.media_type ?? null, legenda: f?.caption ?? "" };
    }),
  };
}
