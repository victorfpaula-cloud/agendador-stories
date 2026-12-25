import type { createAdminClient } from "@/lib/supabase/admin";
import type { ItemDoDia } from "@/lib/linhaDoDia";
import { agoraEmSaoPaulo } from "@/lib/days";
import { valeNoDia } from "@/lib/periodo";

// Extras da tela Hoje. SÓ LEITURA: nada aqui escreve no banco nem fala com o
// Instagram nem com o serviço de previsão (usa a última leitura já guardada).

type Admin = ReturnType<typeof createAdminClient>;

export type Proximo = { item: ItemDoDia; emMinutos: number; juntos: number } | null;

// Próximo item agendado de hoje que ainda não passou da hora.
export function proximoASair(itens: ItemDoDia[], agoraMin: number): Proximo {
  const futuros = itens.filter((i) => i.status === "agendado" && i.minutos >= agoraMin).sort((a, b) => a.minutos - b.minutos);
  if (futuros.length === 0) return null;
  // `juntos`: quantos outros saem no mesmo horário.
  const juntos = futuros.filter((i) => i.minutos === futuros[0].minutos).length - 1;
  return { item: futuros[0], emMinutos: futuros[0].minutos - agoraMin, juntos };
}

export function textoContagem(min: number): string {
  if (min <= 0) return "agora";
  if (min < 60) return `em ${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m === 0 ? `em ${h}h` : `em ${h}h${String(m).padStart(2, "0")}`;
}

export type ClimaConta = {
  contaId: string;
  cidade: string;
  ligado: boolean;
  tipos: ("chuva" | "calor" | "frio")[];
  temperatura: number | null;
  chuvaMm: number | null;
  lidoEm: string | null;
  postadosHoje: number;
};

export async function buscarClimaHoje(admin: Admin, dia: string): Promise<{ lista: ClimaConta[]; falhou: boolean }> {
  const [cfg, posts] = await Promise.all([
    admin
      .from("story_weather_config")
      .select("account_id, ativo, cidade, chuva_ativa, calor_ativo, frio_ativo, ultima_leitura, accounts(is_active)")
      .not("cidade", "is", null),
    admin.from("story_weather_posts").select("account_id, status").eq("dia", dia).eq("status", "success"),
  ]);
  if (cfg.error || posts.error) return { lista: [], falhou: true };
  const feitos = new Map<string, number>();
  for (const p of (posts.data ?? []) as { account_id: string }[]) feitos.set(p.account_id, (feitos.get(p.account_id) ?? 0) + 1);

  type Linha = {
    account_id: string; ativo: boolean; cidade: string | null; chuva_ativa: boolean; calor_ativo: boolean; frio_ativo: boolean;
    ultima_leitura: { temperatura_agora?: number | null; chuva_mm_proxima_hora?: number | null; lido_em?: string } | null;
    accounts: { is_active: boolean } | { is_active: boolean }[] | null;
  };
  const lista: ClimaConta[] = [];
  for (const c of (cfg.data ?? []) as unknown as Linha[]) {
    const conta = Array.isArray(c.accounts) ? c.accounts[0] : c.accounts;
    if (!conta?.is_active || !c.cidade) continue;
    const tipos: ClimaConta["tipos"] = [];
    if (c.chuva_ativa) tipos.push("chuva");
    if (c.calor_ativo) tipos.push("calor");
    if (c.frio_ativo) tipos.push("frio");
    lista.push({
      contaId: c.account_id,
      cidade: c.cidade,
      ligado: c.ativo,
      tipos,
      temperatura: c.ultima_leitura?.temperatura_agora ?? null,
      chuvaMm: c.ultima_leitura?.chuva_mm_proxima_hora ?? null,
      lidoEm: c.ultima_leitura?.lido_em ?? null,
      postadosHoje: feitos.get(c.account_id) ?? 0,
    });
  }
  return { lista, falhou: false };
}

export type EstoqueBaixo = { contaId: string; categoria: string; novas: number; total: number };

// Categorias do Story Engine com horário programado e poucas artes nunca usadas.
export const ESTOQUE_MINIMO = 3;

export async function buscarEstoqueBaixo(admin: Admin): Promise<{ lista: EstoqueBaixo[]; falhou: boolean }> {
  const [cats, itens] = await Promise.all([
    admin.from("story_ciclo_categoria").select("id, account_id, nome, ativa, valida_de, valida_ate, story_ciclo_horario(id)"),
    admin.from("story_ciclo_item").select("category_id, usado_em"),
  ]);
  if (cats.error || itens.error) return { lista: [], falhou: true };
  const cont = new Map<string, { total: number; novas: number }>();
  for (const i of (itens.data ?? []) as { category_id: string; usado_em: string | null }[]) {
    const c = cont.get(i.category_id) ?? { total: 0, novas: 0 };
    c.total += 1;
    if (!i.usado_em) c.novas += 1;
    cont.set(i.category_id, c);
  }
  const lista: EstoqueBaixo[] = [];
  for (const c of (cats.data ?? []) as { id: string; account_id: string; nome: string; ativa: boolean; valida_de: string | null; valida_ate: string | null; story_ciclo_horario: { id: string }[] | null }[]) {
    if (!c.ativa || !valeNoDia(c, agoraEmSaoPaulo().dataISO) || (c.story_ciclo_horario ?? []).length === 0) continue;
    const n = cont.get(c.id) ?? { total: 0, novas: 0 };
    if (n.novas < ESTOQUE_MINIMO) lista.push({ contaId: c.account_id, categoria: c.nome, novas: n.novas, total: n.total });
  }
  lista.sort((a, b) => a.novas - b.novas);
  return { lista, falhou: false };
}
