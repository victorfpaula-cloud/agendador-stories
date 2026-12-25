// Traduz a mensagem crua de uma falha (quase sempre em inglês, vinda da Meta) para:
//  - `titulo` e `explicacao`: português simples, para as telas;
//  - `o_que_fazer`: instrução para agentes de IA (ver docs/API-AGENTES.md).
// É uma heurística por texto; a mensagem original nunca é perdida.

export type MotivoErro =
  | "dia_fechado"
  | "conta_pausada"
  | "travou_no_meio"
  | "passou_do_horario"
  | "token_ou_permissao"
  | "limite_da_meta"
  | "midia_recusada"
  | "instabilidade"
  | "outro";

export type ErroExplicado = { motivo: MotivoErro; titulo: string; explicacao: string; o_que_fazer: string };

const EXPLICACOES: Record<MotivoErro, Omit<ErroExplicado, "motivo">> = {
  dia_fechado: {
    titulo: "O dia estava fechado",
    explicacao: "Este dia está marcado como fechado, então nada foi publicado.",
    o_que_fazer: "O dia estava fechado. Para sair mesmo assim, agende em Datas especiais com ignorar_dia_fechado=true. Post do Feed: tentar_de_novo num dia aberto.",
  },
  conta_pausada: {
    titulo: "A conta estava pausada",
    explicacao: "Conta pausada não publica nada. Retome a conta e agende de novo.",
    o_que_fazer: "A conta estava pausada. Retome a conta e use tentar_de_novo (Feed e Datas especiais) ou reagende.",
  },
  travou_no_meio: {
    titulo: "Parou no meio da publicação",
    explicacao: "A publicação começou e não confirmou o fim, então pode ter saído. Confira no Instagram antes de publicar de novo.",
    o_que_fazer: "A publicação começou e não confirmou o fim: PODE ter saído. Confira no Instagram antes, senão sai repetido. Se não saiu: tentar_de_novo com confirmar=true (Feed e Datas especiais) ou reagende.",
  },
  passou_do_horario: {
    titulo: "Passou muito do horário",
    explicacao: "Não deu para publicar até 2 horas depois do horário marcado, então não saiu fora de hora.",
    o_que_fazer: "Passou mais de 2 horas do horário e não foi publicado fora de hora. Se ainda fizer sentido, use tentar_de_novo (Feed e Datas especiais) ou reagende.",
  },
  token_ou_permissao: {
    titulo: "A conexão com o Instagram caiu",
    explicacao: "O acesso desta conta expirou ou perdeu a permissão. Enquanto não reconectar, nada mais sai nela.",
    o_que_fazer: "A conexão com o Instagram expirou ou perdeu permissão. Use reconectar_conta; se não resolver, faça o login no Instagram de novo pelo app (Ajustes da conta). Depois, tentar_de_novo (Feed e Datas especiais).",
  },
  limite_da_meta: {
    titulo: "O Instagram limitou as publicações",
    explicacao: "Esta conta passou do limite de publicações do Instagram. Costuma liberar em algumas horas.",
    o_que_fazer: "Limite de chamadas/publicações da Meta. Espere um pouco e use tentar_de_novo (Feed e Datas especiais) ou reagende.",
  },
  midia_recusada: {
    titulo: "O Instagram não aceitou o arquivo",
    explicacao: "O formato, o tamanho ou a proporção não passou. Troque a arte por outra.",
    o_que_fazer: "O Instagram recusou a mídia (formato, proporção, tamanho ou link). Troque a arte: no Feed, editar_post_feed com midias; nos outros, agende com outra.",
  },
  instabilidade: {
    titulo: "O Instagram não respondeu",
    explicacao: "Foi uma falha passageira do Instagram ou da rede. Tentar de novo costuma resolver.",
    o_que_fazer: "Falha de rede/instabilidade. Use tentar_de_novo (Feed e Datas especiais) ou reagende.",
  },
  outro: {
    titulo: "O Instagram recusou a publicação",
    explicacao: "Não reconheci o motivo. Veja a mensagem original abaixo.",
    o_que_fazer: "Veja a mensagem em `erro`; se persistir, avise o Victor.",
  },
};

const tem = (m: string, ...partes: string[]) => partes.some((p) => m.includes(p));

function motivoDe(m: string): MotivoErro {
  if (tem(m, "dia fechado")) return "dia_fechado";
  if (tem(m, "pausada")) return "conta_pausada";
  // Mensagens do próprio app: vêm antes das regras genéricas ("mídia", "token"...).
  if (tem(m, "travou")) return "travou_no_meio";
  if (tem(m, "passou mais de 2 horas")) return "passou_do_horario";
  // A arte ainda estava sendo processada do lado de lá: não é problema do arquivo.
  if (tem(m, "tempo esgotado", "demorou demais", "media id is not available")) return "instabilidade";
  if (tem(m, "access token", "oauth", "session has expired", "token", "(#190)", "(#10)", "permission", "checkpoint", "not authorized")) return "token_ou_permissao";
  if (tem(m, "rate limit", "request limit", "limit how often", "maximum number of posts", "too many", "temporarily blocked", "(#4)", "(#9)", "(#17)", "(#32)", "(#613)")) return "limite_da_meta";
  if (tem(m, "image_url", "video_url", "media", "aspect", "format", "mídia", "arquivo", "(#100)", "2207")) return "midia_recusada";
  if (tem(m, "timeout", "timed out", "econn", "fetch failed", "socket", "unknown error", "unexpected error", "retry", "temporarily unavailable", "http 5", "502", "503", "504")) return "instabilidade";
  return "outro";
}

export const explicarMotivo = (motivo: MotivoErro): ErroExplicado => ({ motivo, ...EXPLICACOES[motivo] });

export function explicarErro(msg: string | null | undefined): ErroExplicado | null {
  if (!msg) return null;
  return explicarMotivo(motivoDe(msg.toLowerCase()));
}
