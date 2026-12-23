import { NextResponse } from "next/server";
import { listarFerramentas } from "@/lib/agente/executar";

export const dynamic = "force-dynamic";

// Descrição (OpenAPI 3.0) da API de leitura para agentes. Não contém dados nem
// segredos; por isso não exige chave.
const dia = { name: "dia", in: "query", required: false, schema: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" }, description: "AAAA-MM-DD (horário de Brasília). Padrão: hoje." };
const contaId = { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" }, description: "Id da conta (veja /contas)." };
const resposta = (descricao: string) => ({ "200": { description: descricao, content: { "application/json": { schema: { type: "object" } } } }, "401": { description: "Chave ausente, inválida ou revogada." } });

export async function GET(req: Request) {
  const url = new URL(req.url);
  const ferramentas = listarFerramentas("total");
  return NextResponse.json({
    openapi: "3.0.3",
    info: {
      title: "Social Base — API para agentes",
      version: "2.0.0",
      description: "Social Base para agentes. Chave \"leitura\": consultas em /api/agente. Chave \"controle total\": também as rotas do app (/api/…, mesmas validações) — veja x-ferramentas-escrita e docs/API-AGENTES.md. Autenticação: Authorization: Bearer sb_… (criada em Mais > Acesso para agentes). Horários em Brasília. Servidor MCP em POST /api/mcp (leitura e, com chave total, escrita).",
    },
    servers: [{ url: `${url.origin}/api/agente` }],
    security: [{ chave: [] }],
    components: { securitySchemes: { chave: { type: "http", scheme: "bearer", description: "Chave sb_…" } } },
    "x-ferramentas-escrita": ferramentas.filter((f) => !f.annotations.readOnlyHint).map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
    paths: {
      // Toda ferramenta do MCP também funciona por HTTP: POST /ferramentas/{nome}.
      ...Object.fromEntries(
        ferramentas.map((f) => [
          `/ferramentas/${f.name}`,
          { post: { summary: f.description, operationId: f.name, requestBody: { required: false, content: { "application/json": { schema: f.inputSchema } } }, responses: resposta("Resultado da ferramenta. Erro: {erro}.") } },
        ])
      ),
      "/upload-url": {
        post: {
          summary: "Guarda uma foto/vídeo de um link https público (chave de controle total)",
          operationId: "enviarMidiaPorUrl",
          requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["url", "bucket", "pasta"], properties: { url: { type: "string" }, bucket: { type: "string", enum: ["feed-media", "story-media"] }, pasta: { type: "string" } } } } } },
          responses: resposta("{url, path, mediaType} para usar em posts e Stories."),
        },
      },
      "/contas": { get: { summary: "Lista as contas", operationId: "listarContas", responses: resposta("Contas: id, nome, usuário do Instagram, ativa.") } },
      "/dia": {
        get: {
          summary: "Agenda e status de um dia (todas as contas ou uma)",
          operationId: "verDia",
          parameters: [dia, { name: "conta_id", in: "query", required: false, schema: { type: "string", format: "uuid" }, description: "Filtra por conta." }],
          responses: resposta("Resumo (publicados/agendados/com erro), próximo a sair e a lista de itens do dia."),
        },
      },
      "/erros": { get: { summary: "Erros recentes que precisam de atenção", operationId: "verErros", responses: resposta("Lista de publicações com erro e o motivo.") } },
      "/resultados": {
        get: {
          summary: "Posts por conta no mês",
          operationId: "verResultados",
          parameters: [{ name: "mes", in: "query", required: false, schema: { type: "string", pattern: "^\\d{4}-\\d{2}$" }, description: "AAAA-MM, até o mês atual. Padrão: mês atual." }],
          responses: resposta("Totais do mês, por conta e por origem, com erros e estoque de artes do Story Engine."),
        },
      },
      "/categorias/{id}/artes": { get: { summary: "Artes de uma categoria do Story Engine (URL original, tipo, uso)", operationId: "verArtesStoryEngine", parameters: [contaId], responses: resposta("Artes: id, tipo, url, ja_usada, usada_em, vezes_usada. Id = categoria (veja /contas/{id}/story-engine).") } },
      "/reutilizar-arte": {
        post: {
          summary: "Copia uma arte do Story Engine para usar em Datas especiais (chave total)",
          operationId: "reutilizarArte",
          requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["arte_id", "conta_id"], properties: { arte_id: { type: "string", format: "uuid" }, conta_id: { type: "string", format: "uuid" } } } } } },
          responses: resposta("{url, path, mediaType, thumbnailDataUrl} para usar no campo media do story-unico."),
        },
      },
      "/contas/{id}/feed-recente": { get: { summary: "Últimos posts do feed (Instagram + app)", operationId: "verFeedRecente", parameters: [contaId, { name: "limite", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 30 } }], responses: resposta("do_instagram (legenda, tipo, link, url_midia, data), aviso e do_app.") } },
      "/contas/{id}/stories-datas-especiais": { get: { summary: "Stories de Datas especiais agendados, com grupo_id", operationId: "verStoriesDatasEspeciais", parameters: [contaId], responses: resposta("Agendamentos agrupados: grupo_id, hora, dias, status, sai_mesmo_com_dia_fechado, url_midia.") } },
      "/contas/{id}/story-engine": { get: { summary: "Categorias do Story Engine de uma conta", operationId: "verStoryEngine", parameters: [contaId], responses: resposta("Categorias, horários, dias e estoque de artes.") } },
      "/contas/{id}/clima": { get: { summary: "Story Weather de uma conta", operationId: "verClima", parameters: [contaId], responses: resposta("Configuração, última leitura e últimos Stories do clima.") } },
    },
  });
}
