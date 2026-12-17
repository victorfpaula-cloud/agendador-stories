import type { createAdminClient } from "@/lib/supabase/admin";
import { listarContas, verArtesStoryEngine, verClima, verFeedRecente, verStoriesDatasEspeciais, verDia, verErros, verResultados, verStoryEngine } from "./consultas";

type Admin = ReturnType<typeof createAdminClient>;

// Ferramentas do servidor MCP — todas SÓ LEITURA, espelham a API /api/agente.
export type Ferramenta = {
  name: string;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties: false };
  executar: (admin: Admin, args: Record<string, unknown>) => Promise<unknown>;
};

const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

export const FERRAMENTAS: Ferramenta[] = [
  {
    name: "listar_contas",
    description: "Lista as contas do Social Base (id, nome, @ do Instagram, se está ativa). Use os ids nas outras ferramentas.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    executar: (a) => listarContas(a),
  },
  {
    name: "ver_dia",
    description: "Tudo que está programado/publicado/com erro em um dia: Semana fixa, Story Engine, Datas especiais, Feed e Clima. Sem argumentos mostra hoje de todas as contas, com o resumo e o próximo a sair.",
    inputSchema: {
      type: "object",
      properties: { dia: { type: "string", description: "AAAA-MM-DD. Padrão: hoje (horário de Brasília)." }, conta_id: { type: "string", description: "Filtra por uma conta (id de listar_contas)." } },
      additionalProperties: false,
    },
    executar: (a, args) => verDia(a, { dia: texto(args.dia), contaId: texto(args.conta_id) }),
  },
  {
    name: "ver_erros",
    description: "Erros recentes que precisam de atenção (publicações que falharam nas contas ativas), com o motivo.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    executar: (a) => verErros(a),
  },
  {
    name: "ver_resultados",
    description: "Quantos posts saíram por conta no mês (do dia 1º ao último dia), separados por origem, com erros e estoque de artes novas do Story Engine.",
    inputSchema: { type: "object", properties: { mes: { type: "string", description: "AAAA-MM. Padrão: mês atual." } }, additionalProperties: false },
    executar: (a, args) => verResultados(a, texto(args.mes)),
  },
  {
    name: "ver_story_engine",
    description: "Categorias do Story Engine de uma conta: horários, dias da semana, total de artes e quantas nunca foram usadas.",
    inputSchema: { type: "object", properties: { conta_id: { type: "string", description: "Id da conta (listar_contas)." } }, required: ["conta_id"], additionalProperties: false },
    executar: (a, args) => verStoryEngine(a, texto(args.conta_id) ?? ""),
  },
  {
    name: "ver_artes_story_engine",
    description: "Lista as artes (fotos/vídeos) de uma categoria do Story Engine: id, tipo, URL pública do arquivo original, se já foi usada, quando e quantas vezes. Ordenadas das mais descansadas (nunca usadas) para as usadas mais recentemente. O id da categoria vem de ver_story_engine.",
    inputSchema: { type: "object", properties: { categoria_id: { type: "string", description: "Id da categoria (ver_story_engine)." } }, required: ["categoria_id"], additionalProperties: false },
    executar: (a, args) => verArtesStoryEngine(a, texto(args.categoria_id) ?? ""),
  },
  {
    name: "ver_feed_recente",
    description: "Últimos posts do feed de uma conta: o que está no Instagram agora (legenda, tipo, link do post, URL da mídia, data) lido na Meta, mais o que o app publicou. Serve para não repetir assunto/prato. Não inclui Stories.",
    inputSchema: { type: "object", properties: { conta_id: { type: "string", description: "Id da conta (listar_contas)." }, limite: { type: "integer", description: "Quantos posts (1 a 30, padrão 12)." } }, required: ["conta_id"], additionalProperties: false },
    executar: (a, args) => verFeedRecente(a, texto(args.conta_id) ?? "", typeof args.limite === "number" ? args.limite : undefined),
  },
  {
    name: "ver_stories_datas_especiais",
    description: "Stories de Datas especiais agendados de uma conta (e dos últimos 3 dias), agrupados por agendamento, com grupo_id, hora, dias, status, se sai mesmo com dia fechado e a URL da mídia. O grupo_id vale para editar_story_data_especial e apagar_story_data_especial.",
    inputSchema: { type: "object", properties: { conta_id: { type: "string", description: "Id da conta (listar_contas)." } }, required: ["conta_id"], additionalProperties: false },
    executar: (a, args) => verStoriesDatasEspeciais(a, texto(args.conta_id) ?? ""),
  },
  {
    name: "ver_clima",
    description: "Configuração do Story Weather de uma conta (cidade, chuva/calor/frio, última leitura) e os últimos 10 Stories do clima.",
    inputSchema: { type: "object", properties: { conta_id: { type: "string", description: "Id da conta (listar_contas)." } }, required: ["conta_id"], additionalProperties: false },
    executar: (a, args) => verClima(a, texto(args.conta_id) ?? ""),
  },
];
