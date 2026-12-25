import type { createAdminClient } from "@/lib/supabase/admin";
import { listarContas, verArtesStoryEngine, verClima, verFeedRecente, verStoriesDatasEspeciais, verDia, verErros, verResultados, verStoryEngine } from "./consultas";
import { panorama, verAcoesDoAgente, verAgenda, verConta, verDesempenho, verDiasFechados, verPostsFeed, verSemanaFixa } from "./visao";

type Admin = ReturnType<typeof createAdminClient>;

// Ferramentas do servidor MCP — todas SÓ LEITURA, espelham a API /api/agente.
export type Ferramenta = {
  name: string;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties: false };
  executar: (admin: Admin, args: Record<string, unknown>) => Promise<unknown>;
};

const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object" as const, properties, required, additionalProperties: false as const });
const CONTA = { type: "string", description: "Id, nome ou @ da conta." };
const CONTA_OPCIONAL = { type: "string", description: "Id, nome ou @ da conta. Sem isso, todas." };
const numero = (v: unknown) => (typeof v === "number" ? v : undefined);

export const FERRAMENTAS: Ferramenta[] = [
  {
    name: "panorama",
    description: "COMECE POR AQUI. Visão geral em uma chamada: todas as contas (com id), resumo de hoje, próximo a sair, erros que precisam de atenção, contas com a conexão caída, dias fechados, Feed e Datas especiais a caminho, artes novas e saúde do sistema (publicacoes_paradas_desde preenchido = nada está saindo).",
    inputSchema: obj({}),
    executar: (a) => panorama(a),
  },
  {
    name: "ver_conta",
    description: "Tudo de UMA conta em uma chamada, com os ids para editar: Story Engine (categorias e horários), Semana fixa, Datas especiais, Feed agendado, clima, dias fechados, Drive, publicação no Facebook e se a conexão com o Instagram está boa.",
    inputSchema: obj({ conta_id: CONTA }, ["conta_id"]),
    executar: (a, args) => verConta(a, texto(args.conta_id) ?? ""),
  },
  {
    name: "ver_agenda",
    description: "Agenda de vários dias seguidos (até 14), de todas as contas ou de uma. Sem datas: hoje e os próximos 6 dias. Cada item traz os ids para editar/apagar.",
    inputSchema: obj({ de: { type: "string", description: "AAAA-MM-DD. Padrão: hoje." }, ate: { type: "string", description: "AAAA-MM-DD. Padrão: 6 dias depois." }, conta_id: CONTA_OPCIONAL }),
    executar: (a, args) => verAgenda(a, { de: texto(args.de), ate: texto(args.ate), contaId: texto(args.conta_id) }),
  },
  {
    name: "ver_posts_feed",
    description: "Posts do Feed no app (agendados, com erro e publicados recentes) com post_id, legenda completa, mídias, contas e motivo do erro. O post_id vale para editar_post_feed, tentar_de_novo e apagar_post_feed; o id das mídias, para mudar a ordem ou trocar uma em editar_post_feed.",
    inputSchema: obj({ conta_id: CONTA_OPCIONAL, status: { type: "string", enum: ["agendado", "erro", "publicado"] } }),
    executar: (a, args) => verPostsFeed(a, { contaId: texto(args.conta_id), status: texto(args.status) }),
  },
  {
    name: "ver_semana_fixa",
    description: "Stories da Semana fixa (repetem toda semana) com slot_id, dia, horário e mídia.",
    inputSchema: obj({ conta_id: CONTA_OPCIONAL }),
    executar: (a, args) => verSemanaFixa(a, texto(args.conta_id)),
  },
  {
    name: "ver_dias_fechados",
    description: "Dias fechados de hoje em diante, de todas as contas ou de uma.",
    inputSchema: obj({ conta_id: CONTA_OPCIONAL }),
    executar: (a, args) => verDiasFechados(a, texto(args.conta_id)),
  },
  {
    name: "ver_desempenho",
    description: "Para insights: curtidas e comentários dos últimos posts do Feed/Reels de uma conta (lidos no Instagram), seguidores, os 5 melhores e a média por formato, dia da semana e período do dia.",
    inputSchema: obj({ conta_id: CONTA, limite: { type: "integer", description: "Quantos posts analisar (5 a 50, padrão 30)." } }, ["conta_id"]),
    executar: (a, args) => verDesempenho(a, texto(args.conta_id) ?? "", numero(args.limite)),
  },
  {
    name: "ver_acoes_do_agente",
    description: "Últimas ações feitas por agentes neste app (quando e o quê). Útil para conferir se algo já foi feito.",
    inputSchema: obj({ limite: { type: "integer", description: "1 a 200, padrão 30." } }),
    executar: (a, args) => verAcoesDoAgente(a, numero(args.limite)),
  },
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
      properties: { dia: { type: "string", description: "AAAA-MM-DD. Padrão: hoje (horário de Brasília)." }, conta_id: { type: "string", description: "Filtra por uma conta (id, nome ou @)." } },
      additionalProperties: false,
    },
    executar: (a, args) => verDia(a, { dia: texto(args.dia), contaId: texto(args.conta_id) }),
  },
  {
    name: "ver_erros",
    description: "Erros recentes que precisam de atenção (publicações que falharam nas contas ativas), com o motivo, os ids e pode_tentar_de_novo (ver tentar_de_novo). conexoes_caidas = contas que não publicam mais até reconectar_conta, vistas na conferência diária antes de algo falhar.",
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
    inputSchema: { type: "object", properties: { conta_id: { type: "string", description: "Id, nome ou @ da conta." } }, required: ["conta_id"], additionalProperties: false },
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
    inputSchema: { type: "object", properties: { conta_id: { type: "string", description: "Id, nome ou @ da conta." }, limite: { type: "integer", description: "Quantos posts (1 a 30, padrão 12)." } }, required: ["conta_id"], additionalProperties: false },
    executar: (a, args) => verFeedRecente(a, texto(args.conta_id) ?? "", typeof args.limite === "number" ? args.limite : undefined),
  },
  {
    name: "ver_stories_datas_especiais",
    description: "Stories de Datas especiais agendados de uma conta (e dos últimos 3 dias), agrupados por agendamento, com grupo_id, hora, dias, status, se sai mesmo com dia fechado e a URL da mídia. O grupo_id vale para editar_story_data_especial, tentar_de_novo e apagar_story_data_especial.",
    inputSchema: { type: "object", properties: { conta_id: { type: "string", description: "Id, nome ou @ da conta." } }, required: ["conta_id"], additionalProperties: false },
    executar: (a, args) => verStoriesDatasEspeciais(a, texto(args.conta_id) ?? ""),
  },
  {
    name: "ver_clima",
    description: "Configuração do Story Weather de uma conta (cidade, chuva/calor/frio, última leitura) e os últimos 10 Stories do clima.",
    inputSchema: { type: "object", properties: { conta_id: { type: "string", description: "Id, nome ou @ da conta." } }, required: ["conta_id"], additionalProperties: false },
    executar: (a, args) => verClima(a, texto(args.conta_id) ?? ""),
  },
];
