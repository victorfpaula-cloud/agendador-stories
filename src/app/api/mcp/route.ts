import { NextResponse } from "next/server";
import { validarChave } from "@/lib/agente/chaves";
import { executarFerramenta, listarFerramentas, type Contexto } from "@/lib/agente/executar";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // publicar um Story pode esperar o Instagram processar o vídeo

// Servidor MCP (Model Context Protocol) do Social Base — HTTP "streamable",
// sem estado, só JSON. Chave "leitura": só as consultas (FERRAMENTAS). Chave
// "total": também as de escrita (FERRAMENTAS_ESCRITA), que chamam as mesmas
// rotas do app e ficam registradas em agent_api_log.
// Autenticação: Authorization: Bearer sb_... (chave criada em Mais > Acesso para agentes).
const VERSOES = ["2025-06-18", "2025-03-26", "2024-11-05"];

const INSTRUCOES = [
  "Social Base: agenda e publica Feed, Reels e Stories de várias contas do Instagram.",
  "Comece por panorama (contas, hoje, erros e próximos dias em uma chamada). Para uma conta, ver_conta traz tudo com os ids; para vários dias, ver_agenda.",
  "Em qualquer ferramenta, conta_id aceita o nome ou o @ da conta.",
  "Para postar, mande midia: {link: \"https://...\"}: o servidor baixa e guarda sozinho. Para reaproveitar arte do Story Engine, use arte_id em agendar_story_data_especial.",
  "Várias ações ou consultas? Use executar_em_lote em vez de uma por uma.",
  "Algo deu erro? ver_erros diz o motivo, o que fazer e se dá para usar tentar_de_novo (Feed e Datas especiais).",
  "Datas e horas são de Brasília. Em dia fechado nada sai, a não ser Datas especiais com ignorar_dia_fechado=true.",
  "Para ideias e análise: ver_desempenho (curtidas, comentários, melhores dias e formatos), ver_resultados e ver_feed_recente.",
  "Stories já publicados não podem ser apagados do Instagram por aqui. Excluir conta, gerenciar chaves e conectar o Meta só pelo app.",
].join("\n");

type Req = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };

const ok = (id: Req["id"], result: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result });
const falha = (id: Req["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function tratar(m: Req, ctx: Contexto) {
  const ehNotificacao = m.id === undefined;
  switch (m.method) {
    case "initialize": {
      const pedida = typeof m.params?.protocolVersion === "string" ? m.params.protocolVersion : "";
      return ok(m.id, {
        protocolVersion: VERSOES.includes(pedida) ? pedida : VERSOES[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "social-base", version: "2.2.0" },
        instructions: INSTRUCOES,
      });
    }
    case "ping":
      return ok(m.id, {});
    case "tools/list":
      return ok(m.id, { tools: listarFerramentas(ctx.escopo) });
    case "tools/call": {
      const r = await executarFerramenta(String(m.params?.name ?? ""), m.params?.arguments, ctx);
      if (!r) return falha(m.id, -32602, "Ferramenta desconhecida.");
      // Sem espaços nem quebras: menos texto pro agente ler, resposta mais rápida.
      return ok(m.id, { isError: !r.ok, content: [{ type: "text", text: typeof r.dados === "string" ? r.dados : JSON.stringify(r.dados) }] });
    }
    default:
      return ehNotificacao ? null : falha(m.id, -32601, "Método não suportado.");
  }
}

export async function POST(req: Request) {
  const chave = await validarChave(req);
  if (!chave.ok) return chave.resposta;

  const corpo = (await req.json().catch(() => null)) as Req | Req[] | null;
  if (!corpo || typeof corpo !== "object") return NextResponse.json(falha(null, -32700, "JSON inválido."), { status: 400 });

  const lote = Array.isArray(corpo);
  const ctx: Contexto = { escopo: chave.escopo, origem: new URL(req.url).origin, auth: req.headers.get("authorization") ?? `Bearer ${req.headers.get("x-api-key") ?? ""}`, chaveId: chave.id, chaveNome: chave.nome };
  // Em lote, as ações rodam uma depois da outra (a ordem importa: ex. enviar mídia e depois postar).
  const respostas: unknown[] = [];
  for (const m of (lote ? corpo : [corpo]).slice(0, 20)) {
    const r = await tratar(m, ctx);
    if (r !== null) respostas.push(r);
  }
  if (respostas.length === 0) return new NextResponse(null, { status: 202 });
  return NextResponse.json(lote ? respostas : respostas[0], { headers: { "Cache-Control": "no-store" } });
}

// Sem canal de eventos do servidor (não é necessário para ferramentas de leitura).
export const GET = () => new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
