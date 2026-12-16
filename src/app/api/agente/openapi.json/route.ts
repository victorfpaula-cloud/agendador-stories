import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// Descrição (OpenAPI 3.0) da API de leitura para agentes. Não contém dados nem
// segredos; por isso não exige chave.
const dia = { name: "dia", in: "query", required: false, schema: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" }, description: "AAAA-MM-DD (horário de Brasília). Padrão: hoje." };
const contaId = { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" }, description: "Id da conta (veja /contas)." };
const resposta = (descricao: string) => ({ "200": { description: descricao, content: { "application/json": { schema: { type: "object" } } } }, "401": { description: "Chave ausente, inválida ou revogada." } });

export async function GET(req: Request) {
  const url = new URL(req.url);
  return NextResponse.json({
    openapi: "3.0.3",
    info: {
      title: "Social Base — API para agentes",
      version: "1.0.0",
      description: "Consulta SOMENTE LEITURA do Social Base. Autenticação: Authorization: Bearer sb_… (chave criada em Mais > Acesso para agentes). Horários em Brasília. Há também um servidor MCP em POST /api/mcp com as mesmas consultas.",
    },
    servers: [{ url: `${url.origin}/api/agente` }],
    security: [{ chave: [] }],
    components: { securitySchemes: { chave: { type: "http", scheme: "bearer", description: "Chave sb_…" } } },
    paths: {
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
      "/contas/{id}/story-engine": { get: { summary: "Categorias do Story Engine de uma conta", operationId: "verStoryEngine", parameters: [contaId], responses: resposta("Categorias, horários, dias e estoque de artes.") } },
      "/contas/{id}/clima": { get: { summary: "Story Weather de uma conta", operationId: "verClima", parameters: [contaId], responses: resposta("Configuração, última leitura e últimos Stories do clima.") } },
    },
  });
}
