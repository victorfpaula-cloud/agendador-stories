import { createAdminClient } from "@/lib/supabase/admin";
import { ehErroEsperado } from "@/lib/linhaDoDia";

// Resultados do mês: o que o app publicou, por conta. Só leitura.
// Fontes (todas já existentes, nada novo no banco):
//  - Semana fixa: publish_log (não é podado).
//  - Story Engine e Feed: publicacoes_historico (registro permanente; as
//    tabelas originais guardam só as últimas publicações).
//  - Datas especiais e Clima: as próprias tabelas (story_unico_posts e
//    story_weather_posts), que não são podadas.
// Erros de Story Engine e Feed só existem enquanto a tabela de origem guarda
// o registro (últimas publicações) — por isso o número de erros pode ser menor
// que o real em meses antigos.
type Admin = ReturnType<typeof createAdminClient>;

export type Origem = "semana" | "engine" | "unico" | "clima" | "feed" | "antigo";
export const ROTULO: Record<Origem, string> = {
  semana: "Semana fixa",
  engine: "Story Engine",
  unico: "Datas especiais",
  clima: "Clima",
  feed: "Feed",
  antigo: "AutoStory (antigo)",
};
export const ORDEM: Origem[] = ["semana", "engine", "unico", "clima", "feed", "antigo"];

export type ResultadoConta = {
  id: string;
  nome: string;
  usuario: string | null;
  avatar: string | null;
  ativa: boolean;
  total: number;
  hoje: number;
  erros: number;
  porOrigem: Record<Origem, number>;
  artesNovas: number;
  artesTotal: number;
};

export type Resultados = {
  mes: string; // AAAA-MM
  rotuloMes: string;
  inicio: string; // AAAA-MM-01
  fim: string; // último dia do mês
  contas: ResultadoConta[];
  totalGeral: number;
  hojeGeral: number;
  errosGeral: number;
  falhou: boolean;
};

export const mesValido = (m: string | undefined | null): m is string => !!m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);

export function somarMes(mes: string, n: number): string {
  const [a, m] = mes.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function limites(mes: string) {
  const [a, m] = mes.split("-").map(Number);
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return { inicio: `${mes}-01`, fim: `${mes}-${String(ultimo).padStart(2, "0")}`, proximo: `${somarMes(mes, 1)}-01` };
}

// O Supabase devolve no máximo 1000 linhas por consulta: busca em páginas.
async function buscarTudo<T>(montar: (de: number, ate: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>): Promise<{ linhas: T[]; erro: boolean }> {
  const linhas: T[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await montar(de, de + 999);
    if (error) return { linhas, erro: true };
    const pagina = (data ?? []) as T[];
    linhas.push(...pagina);
    if (pagina.length < 1000) break;
  }
  return { linhas, erro: false };
}

export async function buscarResultados(admin: Admin, mes: string, hoje: string): Promise<Resultados> {
  const { inicio, fim, proximo } = limites(mes);
  const [a, m] = mes.split("-").map(Number);
  const rotuloMes = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(a, m - 1, 1)));
  const inicioTs = new Date(`${inicio}T00:00:00-03:00`).toISOString();
  const proximoTs = new Date(`${proximo}T00:00:00-03:00`).toISOString();

  const [contasR, logs, historico, unicos, climas, erroLog, erroCiclo, erroUnico, erroClima, feedErro, categoriasR] = await Promise.all([
    admin.from("accounts").select("id, name, ig_username, avatar_url, is_active").order("name", { ascending: true }),
    buscarTudo<{ account_id: string; scheduled_for: string }>((de, ate) =>
      admin.from("publish_log").select("account_id, scheduled_for").eq("status", "success").gte("scheduled_for", inicio).lt("scheduled_for", proximo).order("scheduled_for").range(de, ate)
    ),
    buscarTudo<{ account_id: string; origem: string; dia: string }>((de, ate) =>
      admin.from("publicacoes_historico").select("account_id, origem, dia").gte("dia", inicio).lt("dia", proximo).order("dia").range(de, ate)
    ),
    buscarTudo<{ account_id: string; dia: string }>((de, ate) =>
      admin.from("story_unico_posts").select("account_id, dia").eq("status", "success").gte("dia", inicio).lt("dia", proximo).order("dia").range(de, ate)
    ),
    buscarTudo<{ account_id: string; dia: string }>((de, ate) =>
      admin.from("story_weather_posts").select("account_id, dia").eq("status", "success").gte("dia", inicio).lt("dia", proximo).order("dia").range(de, ate)
    ),
    buscarTudo<{ account_id: string; error_message: string | null }>((de, ate) =>
      admin.from("publish_log").select("account_id, error_message").eq("status", "error").gte("scheduled_for", inicio).lt("scheduled_for", proximo).range(de, ate)
    ),
    buscarTudo<{ account_id: string; error_message: string | null }>((de, ate) =>
      admin.from("story_ciclo_posts").select("account_id, error_message").eq("status", "error").gte("dia", inicio).lt("dia", proximo).range(de, ate)
    ),
    buscarTudo<{ account_id: string; error_message: string | null }>((de, ate) =>
      admin.from("story_unico_posts").select("account_id, error_message").eq("status", "error").gte("dia", inicio).lt("dia", proximo).range(de, ate)
    ),
    buscarTudo<{ account_id: string; error_message: string | null }>((de, ate) =>
      admin.from("story_weather_posts").select("account_id, error_message").eq("status", "error").gte("dia", inicio).lt("dia", proximo).range(de, ate)
    ),
    admin.from("feed_posts").select("feed_post_accounts(account_id, status, error_message)").gte("scheduled_at", inicioTs).lt("scheduled_at", proximoTs),
    admin.from("story_ciclo_categoria").select("id, account_id"),
  ]);

  // Estoque do Story Engine: artes "novas" (nunca usadas) por conta.
  const catConta = new Map(((categoriasR.data ?? []) as { id: string; account_id: string }[]).map((c) => [c.id, c.account_id]));
  const itens = await buscarTudo<{ category_id: string; usado_em: string | null }>((de, ate) =>
    admin.from("story_ciclo_item").select("category_id, usado_em").range(de, ate)
  );

  const falhou =
    !!contasR.error || !!categoriasR.error || !!feedErro.error ||
    [logs, historico, unicos, climas, erroLog, erroCiclo, erroUnico, erroClima, itens].some((r) => r.erro);

  const vazio = (): Record<Origem, number> => ({ semana: 0, engine: 0, unico: 0, clima: 0, feed: 0, antigo: 0 });
  const mapa = new Map<string, ResultadoConta>();
  for (const c of (contasR.data ?? []) as { id: string; name: string; ig_username: string | null; avatar_url: string | null; is_active: boolean }[]) {
    mapa.set(c.id, { id: c.id, nome: c.name.trim(), usuario: c.ig_username, avatar: c.avatar_url, ativa: c.is_active, total: 0, hoje: 0, erros: 0, porOrigem: vazio(), artesNovas: 0, artesTotal: 0 });
  }

  const conta = (id: string) => mapa.get(id);
  const somar = (id: string, origem: Origem, dia: string) => {
    const c = conta(id);
    if (!c) return;
    c.porOrigem[origem] += 1;
    c.total += 1;
    if (dia === hoje) c.hoje += 1;
  };

  for (const l of logs.linhas) somar(l.account_id, "semana", l.scheduled_for);
  for (const h of historico.linhas) somar(h.account_id, h.origem === "feed" ? "feed" : h.origem === "autostory" ? "antigo" : "engine", h.dia);
  for (const u of unicos.linhas) somar(u.account_id, "unico", u.dia);
  for (const w of climas.linhas) somar(w.account_id, "clima", w.dia);

  for (const lista of [erroLog.linhas, erroCiclo.linhas, erroUnico.linhas, erroClima.linhas]) {
    for (const e of lista) if (!ehErroEsperado(e.error_message)) { const c = conta(e.account_id); if (c) c.erros += 1; }
  }
  for (const f of (feedErro.data ?? []) as { feed_post_accounts: { account_id: string; status: string; error_message: string | null }[] | null }[]) {
    for (const fa of f.feed_post_accounts ?? []) {
      if (fa.status === "error" && !ehErroEsperado(fa.error_message)) { const c = conta(fa.account_id); if (c) c.erros += 1; }
    }
  }

  for (const it of itens.linhas) {
    const c = conta(catConta.get(it.category_id) ?? "");
    if (!c) continue;
    c.artesTotal += 1;
    if (!it.usado_em) c.artesNovas += 1;
  }

  const contas = Array.from(mapa.values());
  return {
    mes, rotuloMes, inicio, fim, contas,
    totalGeral: contas.reduce((s, c) => s + c.total, 0),
    hojeGeral: contas.reduce((s, c) => s + c.hoje, 0),
    errosGeral: contas.reduce((s, c) => s + c.erros, 0),
    falhou,
  };
}
