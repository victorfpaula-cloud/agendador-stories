import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { validarChave } from "@/lib/agente/chaves";
import { ErroDeUso } from "@/lib/agente/consultas";
import { FERRAMENTAS } from "@/lib/agente/ferramentas";

export const dynamic = "force-dynamic";

// Servidor MCP (Model Context Protocol) do Social Base — HTTP "streamable",
// sem estado, só JSON. SÓ LEITURA: as ferramentas são as de FERRAMENTAS.
// Autenticação: Authorization: Bearer sb_... (chave criada em Mais > Acesso para agentes).
const VERSOES = ["2025-06-18", "2025-03-26", "2024-11-05"];

type Req = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };

const ok = (id: Req["id"], result: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result });
const falha = (id: Req["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function tratar(m: Req) {
  const ehNotificacao = m.id === undefined;
  switch (m.method) {
    case "initialize": {
      const pedida = typeof m.params?.protocolVersion === "string" ? m.params.protocolVersion : "";
      return ok(m.id, {
        protocolVersion: VERSOES.includes(pedida) ? pedida : VERSOES[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "social-base", version: "1.0.0" },
        instructions: "Consulta (somente leitura) as contas, a agenda do dia, erros, resultados do mês, Story Engine e clima do Social Base. Horários em Brasília.",
      });
    }
    case "ping":
      return ok(m.id, {});
    case "tools/list":
      return ok(m.id, { tools: FERRAMENTAS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema, annotations: { readOnlyHint: true } })) });
    case "tools/call": {
      const nome = m.params?.name;
      const f = FERRAMENTAS.find((x) => x.name === nome);
      if (!f) return falha(m.id, -32602, "Ferramenta desconhecida.");
      const args = (m.params?.arguments && typeof m.params.arguments === "object" ? m.params.arguments : {}) as Record<string, unknown>;
      try {
        const dados = await f.executar(createAdminClient(), args);
        return ok(m.id, { content: [{ type: "text", text: JSON.stringify(dados, null, 2) }] });
      } catch (e) {
        const msg = e instanceof ErroDeUso ? e.message : "Erro ao ler os dados.";
        return ok(m.id, { isError: true, content: [{ type: "text", text: msg }] });
      }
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
  const respostas = (await Promise.all((lote ? corpo : [corpo]).slice(0, 20).map(tratar))).filter((r) => r !== null);
  if (respostas.length === 0) return new NextResponse(null, { status: 202 });
  return NextResponse.json(lote ? respostas : respostas[0], { headers: { "Cache-Control": "no-store" } });
}

// Sem canal de eventos do servidor (não é necessário para ferramentas de leitura).
export const GET = () => new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
