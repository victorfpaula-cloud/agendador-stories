import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { validarChave, type Escopo } from "@/lib/agente/chaves";
import { ErroDeUso } from "@/lib/agente/consultas";
import { FERRAMENTAS } from "@/lib/agente/ferramentas";
import { FERRAMENTAS_ESCRITA } from "@/lib/agente/escrita";
import { copiarArteParaStory, enviarMidiaPorUrl } from "@/lib/agente/midia";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // publicar um Story pode esperar o Instagram processar o vídeo

// Servidor MCP (Model Context Protocol) do Social Base — HTTP "streamable",
// sem estado, só JSON. Chave "leitura": só as consultas (FERRAMENTAS). Chave
// "total": também as de escrita (FERRAMENTAS_ESCRITA), que chamam as mesmas
// rotas do app e ficam registradas em agent_api_log.
// Autenticação: Authorization: Bearer sb_... (chave criada em Mais > Acesso para agentes).
const VERSOES = ["2025-06-18", "2025-03-26", "2024-11-05"];

type Req = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };

const ok = (id: Req["id"], result: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result });
const falha = (id: Req["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

type Contexto = { escopo: Escopo; origem: string; auth: string; chaveId: string; chaveNome: string };

const UPLOAD_URL = {
  name: "enviar_midia_por_url",
  description: "Baixa uma foto/vídeo de um link https público, guarda no Storage e devolve {url, path, mediaType} para usar nas ferramentas de post/Story (campo midia: {url, path, tipo}).",
  inputSchema: { type: "object" as const, properties: { url: { type: "string" }, bucket: { type: "string", enum: ["feed-media", "story-media"] }, pasta: { type: "string", description: "Ex.: feed/ID_DA_CONTA ou story/ID_DA_CONTA" } }, required: ["url", "bucket", "pasta"], additionalProperties: false },
};

async function tratar(m: Req, ctx: Contexto) {
  const ehNotificacao = m.id === undefined;
  switch (m.method) {
    case "initialize": {
      const pedida = typeof m.params?.protocolVersion === "string" ? m.params.protocolVersion : "";
      return ok(m.id, {
        protocolVersion: VERSOES.includes(pedida) ? pedida : VERSOES[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "social-base", version: "1.0.0" },
        instructions: "Social Base: consulta contas, agenda do dia, erros, resultados do mês, Story Engine e clima. Com chave de controle total também cria, edita, apaga e publica (Feed, Stories, Story Engine, Story Weather, Semana fixa, dias fechados). Para postar com mídia, primeiro use enviar_midia_por_url e depois passe o resultado em midia/midias. Horários em Brasília.",
      });
    }
    case "ping":
      return ok(m.id, {});
    case "tools/list":
      return ok(m.id, {
        tools: [
          ...FERRAMENTAS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema, annotations: { readOnlyHint: true } })),
          ...(ctx.escopo === "total"
            ? [UPLOAD_URL, ...FERRAMENTAS_ESCRITA].map(({ name, description, inputSchema }) => ({ name, description, inputSchema, annotations: { readOnlyHint: false } }))
            : []),
        ],
      });
    case "tools/call": {
      const nome = m.params?.name;
      const args = (m.params?.arguments && typeof m.params.arguments === "object" ? m.params.arguments : {}) as Record<string, unknown>;
      const escrita = FERRAMENTAS_ESCRITA.find((x) => x.name === nome);
      if (escrita || nome === UPLOAD_URL.name) {
        if (ctx.escopo !== "total") return ok(m.id, { isError: true, content: [{ type: "text", text: "Esta chave é só de leitura. Crie uma chave de controle total em Mais > Acesso para agentes." }] });
        try {
          if (nome === UPLOAD_URL.name) {
            const admin = createAdminClient();
            const r = await enviarMidiaPorUrl(admin, { url: String(args.url ?? ""), bucket: String(args.bucket ?? ""), pasta: String(args.pasta ?? "") });
            await admin.from("agent_api_log").insert({ key_id: ctx.chaveId, chave_nome: ctx.chaveNome, metodo: "POST", caminho: "/api/agente/upload-url" });
            return ok(m.id, { content: [{ type: "text", text: JSON.stringify(r, null, 2) }] });
          }
          // Agendar Story reaproveitando uma arte do Story Engine: copia o arquivo no Storage.
          let copia: { path: string } | null = null;
          if (nome === "agendar_story_data_especial" && args.arte_id && !args.midia) {
            const admin = createAdminClient();
            const c2 = await copiarArteParaStory(admin, String(args.arte_id), String(args.conta_id ?? ""));
            copia = c2;
            args.midia = { url: c2.url, path: c2.path, tipo: c2.mediaType };
          }
          if (nome === "agendar_story_data_especial" && !args.midia) throw new ErroDeUso("Informe midia ou arte_id.");
          const c = escrita!.montar(args);
          const r = await fetch(`${ctx.origem}${c.caminho}`, {
            method: c.metodo,
            headers: { Authorization: ctx.auth, "Content-Type": "application/json" },
            body: c.corpo === undefined ? undefined : JSON.stringify(c.corpo),
            cache: "no-store",
          });
          const texto = await r.text();
          if (!r.ok && copia) await createAdminClient().storage.from("story-media").remove([copia.path]).catch(() => null);
          return ok(m.id, { isError: !r.ok, content: [{ type: "text", text: r.ok ? texto || "Feito." : `Erro ${r.status}: ${texto}` }] });
        } catch (e) {
          const msg = e instanceof ErroDeUso || (e instanceof Error && e.message === "Id inválido.") ? (e as Error).message : "Não consegui executar a ação.";
          return ok(m.id, { isError: true, content: [{ type: "text", text: msg }] });
        }
      }
      const f = FERRAMENTAS.find((x) => x.name === nome);
      if (!f) return falha(m.id, -32602, "Ferramenta desconhecida.");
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
