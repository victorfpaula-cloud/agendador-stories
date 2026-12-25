import { ErroDeUso } from "./consultas";

// Ferramentas de ESCRITA do servidor MCP (só para chaves de controle total).
// Cada uma chama a MESMA rota que o app usa, com as mesmas validações; o
// middleware confere a chave de novo e registra a ação em agent_api_log.

export type Metodo = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
type Args = Record<string, unknown>;

export type FerramentaEscrita = {
  name: string;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties: false };
  leitura?: boolean; // não altera nada (só marca a ferramenta como consulta)
  montar: (a: Args) => { metodo: Metodo; caminho: string; corpo?: unknown };
};

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const id = (v: unknown) => {
  const s = str(v);
  if (!/^[0-9a-f-]{36}$/i.test(s)) throw new Error("Id inválido.");
  return s;
};

const MIDIA = {
  type: "object",
  description: "Mande só link (https público de uma foto ou vídeo) e o servidor baixa e guarda sozinho. Ou, para arquivo já guardado, url + path + tipo.",
  properties: { link: { type: "string", description: "Link https público do arquivo (jeito mais rápido)." }, url: { type: "string" }, path: { type: "string" }, tipo: { type: "string", enum: ["IMAGE", "VIDEO"] } },
  additionalProperties: false,
};
const mid = (m: unknown) => {
  const o = (m ?? {}) as Args;
  return { url: str(o.url), path: str(o.path), mediaType: str(o.tipo) };
};
// Data e hora sem fuso ("2026-12-24T18:00") são horário de Brasília.
export const dataHoraSP = (v: unknown) => {
  const t = str(v).replace(" ", "T");
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(t) ? `${t.length === 16 ? `${t}:00` : t}-03:00` : t;
};
const midias = (l: unknown) => (Array.isArray(l) ? l.map(mid) : []);
// Na edição de um post do Feed: { id } mantém a mídia que já está nele.
const MIDIA_DO_POST = {
  type: "object",
  description: "{id} mantém uma mídia que já está no post (id de ver_posts_feed); {link} acrescenta uma foto ou vídeo novo.",
  properties: { id: { type: "string" }, ...MIDIA.properties },
  additionalProperties: false,
};
const midiasDoPost = (l: unknown) => (Array.isArray(l) ? l.map((m) => (str((m as Args | null)?.id) ? { id: str((m as Args).id) } : mid(m))) : undefined);
const COLAB = { type: "array", items: { type: "string" }, description: "Até 3 @ de colaboradores (collab), opcional." };

const CONFIRMAR = { type: "boolean", description: "Só quando o motivo foi travou_no_meio: true = já conferi no Instagram (ver_feed_recente) que não saiu, pode publicar." };

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object" as const, properties, required, additionalProperties: false as const });
const CONTA = { type: "string", description: "Id, nome ou @ da conta (ex.: \"Stop Bike\")." };

export const FERRAMENTAS_ESCRITA: FerramentaEscrita[] = [
  {
    name: "criar_post_feed",
    description: "Cria um post no Feed (foto, Reels ou carrossel de até 10 arquivos) em uma ou mais contas. Agende com data_hora (futuro, horário de Brasília, ex.: 2026-12-20T18:00) ou use publicar_agora=true (sai no próximo ciclo de 5 min).",
    inputSchema: obj({ conta_ids: { type: "array", items: { type: "string" }, description: "Ids, nomes ou @ das contas." }, legenda: { type: "string" }, data_hora: { type: "string" }, publicar_agora: { type: "boolean" }, midias: { type: "array", items: MIDIA }, colaboradores: COLAB }, ["conta_ids", "midias"]),
    montar: (a) => ({ metodo: "POST", caminho: "/api/feed-posts", corpo: { accountIds: a.conta_ids, caption: str(a.legenda), scheduledAt: dataHoraSP(a.data_hora), publicarAgora: a.publicar_agora === true, media: midias(a.midias), colaboradores: a.colaboradores } }),
  },
  {
    name: "editar_post_feed",
    description: "Edita um post do Feed agendado ou que deu erro (contas, legenda, horário, colaboradores e mídias). Envie só o que muda; o resto fica como está. Post com erro volta para a fila: mande data_hora (futuro) ou publicar_agora=true. Para trocar fotos ou a ordem, mande midias com a lista COMPLETA na ordem final, ex.: [{\"id\": \"...\"}, {\"link\": \"https://...\"}].",
    inputSchema: obj({ post_id: { type: "string" }, conta_ids: { type: "array", items: { type: "string" }, description: "Ids, nomes ou @ das contas." }, legenda: { type: "string" }, data_hora: { type: "string" }, publicar_agora: { type: "boolean" }, midias: { type: "array", items: MIDIA_DO_POST }, colaboradores: COLAB, confirmar: CONFIRMAR }, ["post_id"]),
    montar: (a) => ({ metodo: "PATCH", caminho: `/api/feed-posts/${id(a.post_id)}`, corpo: { accountIds: a.conta_ids, caption: str(a.legenda), scheduledAt: dataHoraSP(a.data_hora), publicarAgora: a.publicar_agora === true, media: midiasDoPost(a.midias), colaboradores: a.colaboradores, confirmar: a.confirmar === true } }),
  },
  {
    name: "tentar_de_novo",
    description: "Manda de novo, agora (sai em até 5 min), uma publicação que deu erro: post do Feed (post_id; só nas contas em que ainda não saiu) ou Story de Datas especiais (grupo_id e dia). Só onde pode_tentar_de_novo=true. Se o motivo foi midia_recusada, troque a arte antes; se foi token_ou_permissao, use reconectar_conta antes.",
    inputSchema: obj({ post_id: { type: "string" }, conta_ids: { type: "array", items: { type: "string" }, description: "Opcional, só para o Feed: ids, nomes ou @ das contas. Sem isso, todas as que faltam." }, grupo_id: { type: "string" }, dia: { type: "string", description: "Dia do Story que deu erro (AAAA-MM-DD)." }, confirmar: CONFIRMAR }),
    montar: (a) => {
      const confirmar = a.confirmar === true;
      if (str(a.post_id)) return { metodo: "POST", caminho: `/api/feed-posts/${id(a.post_id)}/tentar-de-novo`, corpo: { accountIds: a.conta_ids, confirmar } };
      if (!str(a.grupo_id) || !str(a.dia)) throw new ErroDeUso("Informe post_id (Feed) ou grupo_id e dia (Datas especiais).");
      return { metodo: "POST", caminho: `/api/story-unico/${id(a.grupo_id)}/tentar-de-novo`, corpo: { dia: str(a.dia), confirmar } };
    },
  },
  {
    name: "apagar_post_feed",
    description: "Apaga um post do Feed agendado (não apaga do Instagram o que já foi publicado).",
    inputSchema: obj({ post_id: { type: "string" } }, ["post_id"]),
    montar: (a) => ({ metodo: "DELETE", caminho: `/api/feed-posts/${id(a.post_id)}` }),
  },
  {
    name: "agendar_story_data_especial",
    description: "Agenda um Story para uma data (Datas especiais). Sem dias nem ate, agenda só 1 dia. Use dias (1 a 7) para repetir em dias seguidos, ou ate (AAAA-MM-DD) para um período. A mídia vem de midia (arquivo já enviado) OU de arte_id (uma arte do Story Engine da MESMA conta, id de ver_artes_story_engine): o servidor copia o arquivo, sem precisar baixar e subir de novo, e o rodízio do Story Engine não muda. Em dia fechado o Story NÃO sai, a não ser que ignorar_dia_fechado=true.",
    inputSchema: obj({ conta_id: CONTA, data: { type: "string", description: "AAAA-MM-DD" }, hora: { type: "string", description: "HH:MM" }, dias: { type: "integer" }, ate: { type: "string" }, midia: MIDIA, arte_id: { type: "string", description: "Id de uma arte do Story Engine desta conta (alternativa a midia)." }, ignorar_dia_fechado: { type: "boolean", description: "true = este Story sai mesmo se o dia estiver fechado (ex.: aviso \"estamos fechados\"). Vale só para este agendamento; padrão false." }, permitir_duplicado: { type: "boolean", description: "Por padrão o servidor recusa (409) se já existe Story de data especial desta conta no mesmo dia e horário. true = agendar mesmo assim." } }, ["conta_id", "data", "hora"]),
    montar: (a) => ({ metodo: "POST", caminho: `/api/accounts/${id(a.conta_id)}/story-unico`, corpo: { data: str(a.data), hora: str(a.hora), dias: a.dias ?? (a.ate ? undefined : 1), ate: a.ate, media: mid(a.midia), ignorarDiaFechado: a.ignorar_dia_fechado === true, permitirDuplicado: a.permitir_duplicado === true } }),
  },
  {
    name: "editar_story_data_especial",
    description: "Edita um Story de Datas especiais sem cancelar e criar de novo. Envie só o que muda: hora, período (de/ate), midia (arte nova) e/ou ignorar_dia_fechado. Vale para os dias que ainda não saíram; o que já foi publicado fica. O grupo_id vem de ver_stories_datas_especiais.",
    inputSchema: obj({ grupo_id: { type: "string" }, hora: { type: "string", description: "HH:MM" }, de: { type: "string", description: "Primeiro dia (AAAA-MM-DD). Num agendamento de um dia só, muda o dia." }, ate: { type: "string", description: "Último dia, inclusive (AAAA-MM-DD)." }, midia: MIDIA, ignorar_dia_fechado: { type: "boolean" }, permitir_duplicado: { type: "boolean", description: "true = salvar mesmo se já existir outro Story de data especial da conta no mesmo dia e horário." } }, ["grupo_id"]),
    montar: (a) => ({ metodo: "PATCH", caminho: `/api/story-unico/${id(a.grupo_id)}`, corpo: { hora: a.hora, de: a.de, ate: a.ate, media: a.midia ? mid(a.midia) : undefined, ignorarDiaFechado: a.ignorar_dia_fechado, permitirDuplicado: a.permitir_duplicado === true } }),
  },
  {
    name: "apagar_story_data_especial",
    description: "Cancela um Story de Datas especiais ainda agendado: o grupo inteiro ou, com dia, só aquele dia.",
    inputSchema: obj({ grupo_id: { type: "string" }, dia: { type: "string", description: "Opcional. AAAA-MM-DD: cancela só esse dia." } }, ["grupo_id"]),
    montar: (a) => ({ metodo: "DELETE", caminho: `/api/story-unico/${id(a.grupo_id)}${str(a.dia) ? `?dia=${encodeURIComponent(str(a.dia))}` : ""}` }),
  },
  {
    name: "disparar_story_weather",
    description: "Publica AGORA um Story do clima (chuva, calor ou frio). O servidor recusa se já saiu outro Story Weather nas últimas 3 horas.",
    inputSchema: obj({ conta_id: CONTA, tipo: { type: "string", enum: ["chuva", "calor", "frio"] } }, ["conta_id", "tipo"]),
    montar: (a) => ({ metodo: "POST", caminho: `/api/accounts/${id(a.conta_id)}/story-weather/disparar`, corpo: { tipo: a.tipo } }),
  },
  {
    name: "configurar_story_weather",
    description: "Liga/desliga e configura o Story Weather de uma conta. Envie só os campos que quer mudar. Para trocar a cidade, envie cidade, latitude e longitude juntos.",
    inputSchema: obj({ conta_id: CONTA, ativo: { type: "boolean" }, cidade: { type: "string" }, latitude: { type: "number" }, longitude: { type: "number" }, chuva_ativa: { type: "boolean" }, calor_ativo: { type: "boolean" }, calor_graus: { type: "integer" }, frio_ativo: { type: "boolean" }, frio_graus: { type: "integer" }, janela_inicio: { type: "string", description: "HH:MM" }, janela_fim: { type: "string", description: "HH:MM" }, max_chuva_por_dia: { type: "integer", description: "1 a 3" } }, ["conta_id"]),
    montar: (a) => { const { conta_id, ...resto } = a; return { metodo: "PUT", caminho: `/api/accounts/${id(conta_id)}/story-weather`, corpo: resto }; },
  },
  {
    name: "adicionar_artes_story_weather",
    description: "Adiciona artes à galeria do Story Weather (chuva, calor ou frio).",
    inputSchema: obj({ conta_id: CONTA, tipo: { type: "string", enum: ["chuva", "calor", "frio"] }, midias: { type: "array", items: MIDIA } }, ["conta_id", "tipo", "midias"]),
    montar: (a) => ({ metodo: "POST", caminho: `/api/accounts/${id(a.conta_id)}/story-weather/itens`, corpo: { tipo: a.tipo, itens: midias(a.midias) } }),
  },
  {
    name: "apagar_arte_story_weather",
    description: "Apaga uma arte da galeria do Story Weather.",
    inputSchema: obj({ item_id: { type: "string" } }, ["item_id"]),
    montar: (a) => ({ metodo: "DELETE", caminho: `/api/story-weather-itens/${id(a.item_id)}` }),
  },
  {
    name: "criar_categoria_story_engine",
    description: "Cria uma categoria do Story Engine (grupo de artes que gira sozinho). dias_semana: 1=segunda ... 7=domingo. Período de validade opcional para campanhas (ex.: Natal até 25/12).",
    inputSchema: obj({ conta_id: CONTA, nome: { type: "string" }, dias_semana: { type: "array", items: { type: "integer" } }, valida_de: { type: "string", description: "Opcional. Primeiro dia (AAAA-MM-DD); vazio tira o limite" }, valida_ate: { type: "string", description: "Opcional. Último dia, inclusive (AAAA-MM-DD); vazio tira o limite" } }, ["conta_id", "nome"]),
    montar: (a) => ({ metodo: "POST", caminho: `/api/accounts/${id(a.conta_id)}/ciclo-categorias`, corpo: { nome: str(a.nome), diasSemana: a.dias_semana, validaDe: a.valida_de, validaAte: a.valida_ate } }),
  },
  {
    name: "editar_categoria_story_engine",
    description: "Edita nome, dias da semana, período de validade ou liga/pausa (ativa) uma categoria do Story Engine. Envie só o que muda.",
    inputSchema: obj({ categoria_id: { type: "string" }, nome: { type: "string" }, dias_semana: { type: "array", items: { type: "integer" } }, valida_de: { type: "string", description: "Opcional. Primeiro dia (AAAA-MM-DD); vazio tira o limite" }, valida_ate: { type: "string", description: "Opcional. Último dia, inclusive (AAAA-MM-DD); vazio tira o limite" }, ativa: { type: "boolean" } }, ["categoria_id"]),
    montar: (a) => ({ metodo: "PATCH", caminho: `/api/ciclo-categorias/${id(a.categoria_id)}`, corpo: { nome: a.nome, diasSemana: a.dias_semana, validaDe: a.valida_de, validaAte: a.valida_ate, ativa: a.ativa } }),
  },
  {
    name: "apagar_categoria_story_engine",
    description: "Apaga uma categoria do Story Engine com TODAS as artes e horários dela (sem volta).",
    inputSchema: obj({ categoria_id: { type: "string" } }, ["categoria_id"]),
    montar: (a) => ({ metodo: "DELETE", caminho: `/api/ciclo-categorias/${id(a.categoria_id)}` }),
  },
  {
    name: "adicionar_horario_story_engine",
    description: "Adiciona um horário (HH:MM) a uma categoria do Story Engine.",
    inputSchema: obj({ categoria_id: { type: "string" }, horario: { type: "string", description: "HH:MM" } }, ["categoria_id", "horario"]),
    montar: (a) => ({ metodo: "POST", caminho: `/api/ciclo-categorias/${id(a.categoria_id)}/horarios`, corpo: { horario: str(a.horario) } }),
  },
  {
    name: "editar_horario_story_engine",
    description: "Muda o horário ou liga/desliga (ativo) um horário do Story Engine.",
    inputSchema: obj({ horario_id: { type: "string" }, horario: { type: "string" }, ativo: { type: "boolean" } }, ["horario_id"]),
    montar: (a) => ({ metodo: "PATCH", caminho: `/api/ciclo-horarios/${id(a.horario_id)}`, corpo: { horario: a.horario, isActive: a.ativo } }),
  },
  {
    name: "apagar_horario_story_engine",
    description: "Apaga um horário do Story Engine.",
    inputSchema: obj({ horario_id: { type: "string" } }, ["horario_id"]),
    montar: (a) => ({ metodo: "DELETE", caminho: `/api/ciclo-horarios/${id(a.horario_id)}` }),
  },
  {
    name: "adicionar_artes_story_engine",
    description: "Adiciona fotos/vídeos a uma categoria do Story Engine.",
    inputSchema: obj({ categoria_id: { type: "string" }, midias: { type: "array", items: MIDIA } }, ["categoria_id", "midias"]),
    montar: (a) => ({ metodo: "POST", caminho: `/api/ciclo-categorias/${id(a.categoria_id)}/itens`, corpo: { itens: midias(a.midias) } }),
  },
  {
    name: "apagar_arte_story_engine",
    description: "Apaga uma arte (foto/vídeo) do Story Engine.",
    inputSchema: obj({ item_id: { type: "string" } }, ["item_id"]),
    montar: (a) => ({ metodo: "DELETE", caminho: `/api/ciclo-itens/${id(a.item_id)}` }),
  },
  {
    name: "criar_story_semana_fixa",
    description: "Cria um Story da Semana fixa: dia da semana (1=segunda ... 7=domingo), horário HH:MM e a mídia.",
    inputSchema: obj({ conta_id: CONTA, dia_da_semana: { type: "integer" }, horario: { type: "string" }, midia: MIDIA }, ["conta_id", "dia_da_semana", "horario", "midia"]),
    montar: (a) => ({ metodo: "POST", caminho: `/api/accounts/${id(a.conta_id)}/slots`, corpo: { day_of_week: a.dia_da_semana, time_of_day: str(a.horario), media: mid(a.midia) } }),
  },
  {
    name: "editar_story_semana_fixa",
    description: "Muda horário e/ou mídia de um Story da Semana fixa.",
    inputSchema: obj({ slot_id: { type: "string" }, horario: { type: "string" }, midia: MIDIA }, ["slot_id"]),
    montar: (a) => ({ metodo: "PATCH", caminho: `/api/slots/${id(a.slot_id)}`, corpo: { time_of_day: a.horario, media: a.midia ? mid(a.midia) : undefined } }),
  },
  {
    name: "apagar_story_semana_fixa",
    description: "Apaga um Story da Semana fixa.",
    inputSchema: obj({ slot_id: { type: "string" } }, ["slot_id"]),
    montar: (a) => ({ metodo: "DELETE", caminho: `/api/slots/${id(a.slot_id)}` }),
  },
  {
    name: "fechar_dia",
    description: "Marca um dia como fechado: a conta não publica nada nesse dia.",
    inputSchema: obj({ conta_id: CONTA, dia: { type: "string", description: "AAAA-MM-DD" }, motivo: { type: "string" } }, ["conta_id", "dia"]),
    montar: (a) => ({ metodo: "POST", caminho: `/api/accounts/${id(a.conta_id)}/dias-fechados`, corpo: { dia: str(a.dia), motivo: str(a.motivo) } }),
  },
  {
    name: "reabrir_dia",
    description: "Reabre um dia que estava marcado como fechado.",
    inputSchema: obj({ conta_id: CONTA, dia: { type: "string", description: "AAAA-MM-DD" } }, ["conta_id", "dia"]),
    montar: (a) => ({ metodo: "DELETE", caminho: `/api/accounts/${id(a.conta_id)}/dias-fechados?dia=${encodeURIComponent(str(a.dia))}` }),
  },
  {
    name: "pausar_ou_retomar_conta",
    description: "Pausa (ativa=false) ou retoma (ativa=true) a conta; também liga/desliga a publicação cruzada no Facebook (cross_post_facebook, cross_post_facebook_stories).",
    inputSchema: obj({ conta_id: CONTA, ativa: { type: "boolean" }, cross_post_facebook: { type: "boolean" }, cross_post_facebook_stories: { type: "boolean" } }, ["conta_id"]),
    montar: (a) => ({ metodo: "PATCH", caminho: `/api/accounts/${id(a.conta_id)}`, corpo: { is_active: a.ativa, cross_post_facebook: a.cross_post_facebook, cross_post_facebook_stories: a.cross_post_facebook_stories } }),
  },
  {
    name: "reconectar_conta",
    description: "Renova a conexão da conta com o Instagram (sem login novo).",
    inputSchema: obj({ conta_id: CONTA }, ["conta_id"]),
    montar: (a) => ({ metodo: "POST", caminho: `/api/accounts/${id(a.conta_id)}/reconectar` }),
  },
  {
    name: "enviar_relatorio_mensal",
    description: "Envia por e-mail o relatório de publicações de uma conta (mes AAAA-MM; incluir_feed opcional).",
    inputSchema: obj({ conta_id: CONTA, mes: { type: "string" }, incluir_feed: { type: "boolean" } }, ["conta_id"]),
    montar: (a) => ({ metodo: "POST", caminho: `/api/accounts/${id(a.conta_id)}/relatorio/enviar`, corpo: { mes: a.mes, incluirFeed: a.incluir_feed } }),
  },
  {
    name: "preparar_upload",
    description: "Gera um link para você enviar (PUT/uploadToSignedUrl) um arquivo direto ao Storage. Prefira enviar_midia_por_url quando o arquivo está num link público.",
    inputSchema: obj({ bucket: { type: "string", enum: ["feed-media", "story-media"] }, pasta: { type: "string" }, nome_arquivo: { type: "string" } }, ["bucket", "pasta", "nome_arquivo"]),
    montar: (a) => ({ metodo: "POST", caminho: "/api/uploads/signed-url", corpo: { bucket: a.bucket, pasta: str(a.pasta), fileName: str(a.nome_arquivo) } }),
  },
  {
    name: "limpar_artes_duplicadas",
    description: "Procura artes repetidas em uma categoria do Story Engine. Sem confirmar=true só conta quantas são; com confirmar=true mantém a melhor de cada grupo e apaga as outras.",
    inputSchema: obj({ categoria_id: { type: "string" }, confirmar: { type: "boolean" } }, ["categoria_id"]),
    montar: (a) => ({ metodo: "POST", caminho: `/api/ciclo-categorias/${id(a.categoria_id)}/duplicadas`, corpo: { confirmar: a.confirmar === true } }),
  },
  {
    name: "configurar_drive",
    description: "Configura a pasta do Google Drive de onde a conta puxa posts do Feed e o horário (HH:MM) em que eles saem. Pasta vazia desliga.",
    inputSchema: obj({ conta_id: CONTA, pasta_drive_id: { type: "string" }, horario_publicacao: { type: "string", description: "HH:MM" } }, ["conta_id", "pasta_drive_id", "horario_publicacao"]),
    montar: (a) => ({ metodo: "PUT", caminho: `/api/accounts/${id(a.conta_id)}/drive-config`, corpo: { pastaDriveId: str(a.pasta_drive_id), horarioPublicacao: str(a.horario_publicacao) } }),
  },
  {
    name: "ler_drive_agora",
    description: "Lê agora a pasta do Google Drive da conta e cria o post do dia, se houver. Seguro repetir: não cria dois posts no mesmo dia.",
    inputSchema: obj({ conta_id: CONTA }, ["conta_id"]),
    montar: (a) => ({ metodo: "POST", caminho: `/api/accounts/${id(a.conta_id)}/drive-config/tentar-de-novo` }),
  },
  {
    name: "testar_story_weather",
    leitura: true,
    description: "Lê a previsão do tempo agora e mostra o que o Story Weather decidiria. Não publica nada.",
    inputSchema: obj({ conta_id: CONTA }, ["conta_id"]),
    montar: (a) => ({ metodo: "GET", caminho: `/api/accounts/${id(a.conta_id)}/story-weather/teste` }),
  },
  {
    name: "buscar_cidade",
    leitura: true,
    description: "Busca uma cidade do Brasil e devolve nome, latitude e longitude para configurar_story_weather.",
    inputSchema: obj({ nome: { type: "string" } }, ["nome"]),
    montar: (a) => ({ metodo: "GET", caminho: `/api/geocode?q=${encodeURIComponent(str(a.nome))}` }),
  },
];
