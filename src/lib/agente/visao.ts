import type { createAdminClient } from "@/lib/supabase/admin";
import { conferirSaude } from "@/lib/batimento";
import { agoraEmSaoPaulo } from "@/lib/days";
import { lerDesempenhoInstagram } from "@/lib/meta";
import { ErroDeUso, classificarErro, ehDia, ehId, nomesDasContas, verClima, verDia, verErros, verStoriesDatasEspeciais, verStoryEngine } from "./consultas";

// Consultas "de uma vez só" para agentes: juntam em UMA chamada o que antes
// exigia várias. SÓ LEITURA, nunca devolvem tokens.

type Admin = ReturnType<typeof createAdminClient>;
type L = Record<string, any>;

const somar = (dia: string, n: number) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const emBrasilia = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("sv-SE", { timeZone: "America/Sao_Paulo", hourCycle: "h23" }).slice(0, 16) : null;

function ler<T = L[]>(r: { data: unknown; error: { message: string } | null }, oQue: string): T {
  if (r.error) throw new ErroDeUso(`Não consegui ler ${oQue} agora. Tente de novo.`);
  return (r.data ?? []) as T;
}

function conferirConta(id?: string) {
  if (id !== undefined && !ehId(id)) throw new ErroDeUso("Conta inválida.");
}

// Posts do Feed do app: agendados, com erro e publicados recentes.
export async function verPostsFeed(admin: Admin, o: { contaId?: string; status?: string }) {
  conferirConta(o.contaId);
  const STATUS: Record<string, string[]> = { agendado: ["pending", "publishing"], erro: ["error"], publicado: ["success"] };
  if (o.status !== undefined && !STATUS[o.status]) throw new ErroDeUso("status deve ser agendado, erro ou publicado.");
  let q = admin
    .from("feed_posts")
    .select("id, caption, media_type, scheduled_at, published_at, status, source, colaboradores, feed_post_media(id, position, media_url, media_type), feed_post_accounts(account_id, status, error_message, tentativas, published_at)")
    .order("scheduled_at", { ascending: false })
    .limit(200);
  if (o.status) q = q.in("status", STATUS[o.status]);
  const [posts, nomes] = await Promise.all([q, nomesDasContas(admin)]);
  return {
    posts: ler(posts, "os posts do Feed")
      .filter((p) => !o.contaId || (p.feed_post_accounts ?? []).some((c: L) => c.account_id === o.contaId))
      .map((p) => ({
        post_id: p.id,
        quando: emBrasilia(p.scheduled_at),
        tipo: p.media_type,
        status: p.status === "success" ? "publicado" : p.status === "error" ? "erro" : p.status === "publishing" ? "publicando" : "agendado",
        pode_editar: p.status === "pending" || p.status === "error",
        ...(p.status === "error" ? { pode_tentar_de_novo: (p.feed_post_media ?? []).length > 0 && p.feed_post_media.every((m: L) => m.media_url) } : {}),
        legenda: p.caption,
        veio_do_drive: p.source === "drive",
        colaboradores: p.colaboradores ?? [],
        midias: [...(p.feed_post_media ?? [])].sort((a: L, b: L) => a.position - b.position).map((m: L) => ({ id: m.id, tipo: m.media_type, url: m.media_url })),
        contas: (p.feed_post_accounts ?? []).map((c: L) => ({ conta_id: c.account_id, conta: nomes.get(c.account_id) ?? null, status: c.status, publicado_em: emBrasilia(c.published_at), erro: c.error_message, erro_detalhado: classificarErro(c.status === "error" ? c.error_message : null) })),
      })),
    observacao: "O app guarda só os publicados mais recentes. Para o histórico no Instagram, use ver_feed_recente ou ver_desempenho.",
  };
}

export async function verSemanaFixa(admin: Admin, contaId?: string) {
  conferirConta(contaId);
  let q = admin.from("schedule_slots").select("id, account_id, day_of_week, time_of_day, media_type, media_url, is_active").order("day_of_week").order("time_of_day");
  if (contaId) q = q.eq("account_id", contaId);
  const [slots, nomes] = await Promise.all([q, nomesDasContas(admin)]);
  return {
    stories: ler(slots, "a Semana fixa").map((s) => ({ slot_id: s.id, conta_id: s.account_id, conta: nomes.get(s.account_id) ?? null, dia_da_semana: s.day_of_week, horario: String(s.time_of_day).slice(0, 5), tipo: s.media_type, url_midia: s.media_url, ativo: s.is_active })),
    observacao: "dia_da_semana: 1 = segunda ... 7 = domingo. Repete toda semana.",
  };
}

export async function verDiasFechados(admin: Admin, contaId?: string) {
  conferirConta(contaId);
  let q = admin.from("dias_fechados").select("account_id, dia, motivo").gte("dia", agoraEmSaoPaulo().dataISO).order("dia");
  if (contaId) q = q.eq("account_id", contaId);
  const [dias, nomes] = await Promise.all([q, nomesDasContas(admin)]);
  return { dias_fechados: ler(dias, "os dias fechados").map((d) => ({ dia: d.dia, conta_id: d.account_id, conta: nomes.get(d.account_id) ?? null, motivo: d.motivo })) };
}

// Agenda de vários dias seguidos (até 14).
export async function verAgenda(admin: Admin, o: { de?: string; ate?: string; contaId?: string }) {
  const de = o.de ?? agoraEmSaoPaulo().dataISO;
  if (!ehDia(de)) throw new ErroDeUso("Data inicial inválida. Use AAAA-MM-DD.");
  const ate = o.ate ?? somar(de, 6);
  if (!ehDia(ate) || ate < de) throw new ErroDeUso("Data final inválida (AAAA-MM-DD, igual ou depois da inicial).");
  if (ate > somar(de, 13)) throw new ErroDeUso("Peça no máximo 14 dias por vez.");
  const dias: string[] = [];
  for (let d = de; d <= ate; d = somar(d, 1)) dias.push(d);
  const lidos: Awaited<ReturnType<typeof verDia>>[] = [];
  for (let i = 0; i < dias.length; i += 5) lidos.push(...(await Promise.all(dias.slice(i, i + 5).map((dia) => verDia(admin, { dia, contaId: o.contaId })))));
  return {
    de,
    ate,
    dias: lidos.map((d) => ({
      dia: d.dia,
      resumo: d.resumo,
      // Enxuto: sem repetir campos vazios em cada item.
      itens: d.itens.map((i) => Object.fromEntries(Object.entries(i).filter(([, v]) => v !== null && v !== undefined))),
      ...(d.leitura_incompleta ? { leitura_incompleta: true } : {}),
    })),
  };
}

// Tudo de UMA conta em uma chamada.
export async function verConta(admin: Admin, contaId: string) {
  if (!ehId(contaId)) throw new ErroDeUso("Conta inválida.");
  const [conta, engine, semana, datas, feed, clima, fechados, drive] = await Promise.all([
    admin.from("accounts").select("id, name, ig_username, is_active, cross_post_facebook, cross_post_facebook_stories, token_obtained_at, conexao_erro, conexao_verificada_em, created_at").eq("id", contaId).maybeSingle(),
    verStoryEngine(admin, contaId),
    verSemanaFixa(admin, contaId),
    verStoriesDatasEspeciais(admin, contaId),
    verPostsFeed(admin, { contaId, status: "agendado" }),
    verClima(admin, contaId),
    verDiasFechados(admin, contaId),
    admin.from("drive_config").select("pasta_drive_id, horario_publicacao").eq("account_id", contaId).maybeSingle(),
  ]);
  if (conta.error) throw new ErroDeUso("Não consegui ler a conta agora. Tente de novo.");
  const c = conta.data as L | null;
  if (!c) throw new ErroDeUso("Conta não encontrada.");
  const d = drive.data as L | null;
  return {
    conta: { conta_id: c.id, nome: String(c.name).trim(), usuario_instagram: c.ig_username, ativa: c.is_active, cross_post_facebook: c.cross_post_facebook, cross_post_facebook_stories: c.cross_post_facebook_stories, conectada_em: emBrasilia(c.token_obtained_at), conexao: { caiu: !!c.conexao_erro, erro: c.conexao_erro, conferida_em: c.conexao_verificada_em ? emBrasilia(c.conexao_verificada_em) : null } },
    story_engine: engine.categorias,
    semana_fixa: semana.stories,
    datas_especiais: datas.agendamentos,
    feed_agendado: feed.posts,
    clima: { configurado: clima.configurado, config: clima.config, artes: clima.artes.length },
    dias_fechados: fechados.dias_fechados,
    drive: d ? { pasta_drive_id: d.pasta_drive_id, horario_publicacao: String(d.horario_publicacao).slice(0, 5) } : null,
  };
}

// Visão geral para começar qualquer conversa: uma chamada só.
export async function panorama(admin: Admin) {
  const { dataISO, horaMinuto } = agoraEmSaoPaulo();
  const em7 = somar(dataISO, 7);
  const [contasR, dia, erros, fechadosR, unicosR, feedR, catsR, itensR, saudeR, saude] = await Promise.all([
    admin.from("accounts").select("id, name, ig_username, is_active").order("name"),
    verDia(admin, {}),
    verErros(admin),
    admin.from("dias_fechados").select("account_id, dia, motivo").gte("dia", dataISO).lte("dia", somar(dataISO, 14)).order("dia"),
    admin.from("story_unico_posts").select("account_id").eq("status", "pending").lte("dia", em7),
    admin.from("feed_posts").select("id, scheduled_at, feed_post_accounts(account_id)").eq("status", "pending").order("scheduled_at"),
    admin.from("story_ciclo_categoria").select("id, account_id, nome, ativa, valida_ate"),
    admin.from("story_ciclo_item").select("category_id").is("usado_em", null),
    admin.from("motor_saude").select("motor, falhas_seguidas, ultimo_erro, atualizado_em").gt("falhas_seguidas", 0),
    conferirSaude(admin),
  ]);
  const contas = ler(contasR, "as contas");
  const nomes = new Map(contas.map((c) => [c.id as string, String(c.name).trim()]));
  const fechados = ler(fechadosR, "os dias fechados");
  const unicos = ler(unicosR, "as Datas especiais");
  const feed = ler(feedR, "o Feed");
  const cats = ler(catsR, "o Story Engine");
  const contaDaCat = new Map(cats.map((c) => [c.id as string, c.account_id as string]));
  const novas = new Map<string, number>();
  for (const i of ler(itensR, "as artes")) { const k = contaDaCat.get(i.category_id); if (k) novas.set(k, (novas.get(k) ?? 0) + 1); }
  return {
    agora: `${dataISO} ${horaMinuto} (Brasília)`,
    hoje: { resumo: dia.resumo, proximo_a_sair: dia.proximo_a_sair, leitura_incompleta: dia.leitura_incompleta },
    precisa_de_atencao: erros.erros,
    conexoes_caidas: erros.conexoes_caidas,
    contas: contas.map((c) => {
      const deHoje = dia.itens.filter((i) => i.conta_id === c.id);
      const n = (s: string) => deHoje.filter((i) => i.status === s).length;
      return {
        conta_id: c.id, nome: nomes.get(c.id), usuario_instagram: c.ig_username, ativa: c.is_active,
        hoje: { publicados: n("publicado"), agendados: n("agendado"), com_erro: n("erro") },
        feed_agendados: feed.filter((f) => (f.feed_post_accounts ?? []).some((a: L) => a.account_id === c.id)).length,
        datas_especiais_proximos_7_dias: unicos.filter((u) => u.account_id === c.id).length,
        story_engine_artes_novas: novas.get(c.id) ?? 0,
        dias_fechados_proximos_14_dias: fechados.filter((f) => f.account_id === c.id).map((f) => f.dia),
      };
    }),
    categorias_com_data_para_acabar: cats.filter((c) => c.ativa && c.valida_ate).map((c) => ({ categoria_id: c.id, conta: nomes.get(c.account_id) ?? null, nome: c.nome, valida_ate: c.valida_ate, ja_encerrada: c.valida_ate < dataISO })),
    motores_com_falha: saudeR.error ? null : (saudeR.data ?? []),
    // Preenchido = nenhuma publicação automática roda desde essa hora.
    publicacoes_paradas_desde: saude.problema === "publicacoes_paradas" ? emBrasilia(saude.desde) : null,
  };
}

// Curtidas e comentários dos últimos posts do Feed + o que funciona melhor.
export async function verDesempenho(admin: Admin, contaId: string, limite?: number) {
  if (!ehId(contaId)) throw new ErroDeUso("Conta inválida.");
  const { data: conta, error } = await admin.from("accounts").select("name, ig_user_id, page_access_token").eq("id", contaId).maybeSingle();
  if (error) throw new ErroDeUso("Não consegui ler a conta agora. Tente de novo.");
  if (!conta) throw new ErroDeUso("Conta não encontrada.");
  const n = Math.min(Math.max(Number(limite) || 30, 5), 50);
  let r: Awaited<ReturnType<typeof lerDesempenhoInstagram>>;
  try {
    r = await lerDesempenhoInstagram(conta.ig_user_id as string, conta.page_access_token as string, n);
  } catch {
    throw new ErroDeUso("Não consegui ler o desempenho no Instagram agora (conexão expirada ou sem permissão de leitura). Se persistir, use reconectar_conta.");
  }
  const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
  const posts = r.posts.map((p) => {
    const quando = p.timestamp ? emBrasilia(new Date(p.timestamp).toISOString()) : null;
    const hora = quando ? Number(quando.slice(11, 13)) : null;
    return {
      quando,
      dia_da_semana: quando ? DIAS[new Date(`${quando.slice(0, 10)}T12:00:00Z`).getUTCDay()] : null,
      periodo: hora === null ? null : hora < 6 ? "madrugada" : hora < 12 ? "manhã" : hora < 18 ? "tarde" : "noite",
      tipo: p.media_product_type === "REELS" ? "REELS" : (p.media_type ?? "OUTRO"),
      curtidas: p.like_count ?? null, // null = curtidas ocultas no post
      comentarios: p.comments_count ?? 0,
      interacoes: (p.like_count ?? 0) + (p.comments_count ?? 0),
      legenda: (p.caption ?? "").slice(0, 160),
      link: p.permalink ?? null,
    };
  });
  const agrupar = (campo: "tipo" | "dia_da_semana" | "periodo") => {
    const g = new Map<string, number[]>();
    for (const p of posts) if (p[campo]) g.set(p[campo]!, [...(g.get(p[campo]!) ?? []), p.interacoes]);
    return Array.from(g, ([nome, v]) => ({ [campo]: nome, posts: v.length, media_de_interacoes: Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 })).sort((a, b) => Number(b.media_de_interacoes) - Number(a.media_de_interacoes));
  };
  return {
    conta: { conta_id: contaId, nome: String(conta.name).trim(), seguidores: r.seguidores, total_de_posts: r.totalDePosts },
    posts_analisados: posts.length,
    por_tipo: agrupar("tipo"),
    por_dia_da_semana: agrupar("dia_da_semana"),
    por_periodo: agrupar("periodo"),
    melhores: [...posts].sort((a, b) => b.interacoes - a.interacoes).slice(0, 5),
    posts,
    observacao: "Só Feed e Reels (curtidas + comentários). Alcance e Stories não estão incluídos. Grupos com poucos posts são só um indício.",
  };
}

// O que os agentes fizeram por aqui.
export async function verAcoesDoAgente(admin: Admin, limite?: number) {
  const n = Math.min(Math.max(Number(limite) || 30, 1), 200);
  const r = await admin.from("agent_api_log").select("chave_nome, metodo, caminho, criada_em").order("criada_em", { ascending: false }).limit(n);
  return { acoes: ler(r, "o registro").map((a) => ({ quando: emBrasilia(a.criada_em), chave: a.chave_nome, acao: `${a.metodo} ${a.caminho}` })) };
}
