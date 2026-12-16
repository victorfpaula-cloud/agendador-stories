# API para agentes de IA (somente leitura)

Permite que um agente (como o Muse) consulte o Social Base sem abrir o navegador.
**Só leitura:** não publica, não altera, não apaga nada. Horários em Brasília.

## Chave de acesso

1. No app: **Mais → Acesso para agentes → Criar chave** (dê um nome, ex.: `Muse`).
2. Copie a chave (`sb_…`). Ela aparece **uma única vez** (no banco fica só o hash).
3. O agente envia `Authorization: Bearer sb_…` em toda chamada (ou o cabeçalho `x-api-key`).
4. Para cortar o acesso: **Revogar** na mesma tela (vale na hora). Máximo de 10 chaves ativas.

Sem chave válida a resposta é `401`.

## Rotas HTTP — base `https://SEU-DOMINIO/api/agente`

| Rota | O que devolve |
|---|---|
| `GET /contas` | Contas: `id`, `nome`, `usuario_instagram`, `ativa` |
| `GET /dia?dia=AAAA-MM-DD&conta_id=…` | Agenda do dia (padrão: hoje, todas as contas): resumo, próximo a sair e itens (Semana fixa, Story Engine, Datas especiais, Feed, Clima) com `status` (`publicado`, `agendado`, `erro`, `pausado`, `fechado`) |
| `GET /erros` | Erros recentes que precisam de atenção, com o motivo |
| `GET /resultados?mes=AAAA-MM` | Posts por conta no mês (padrão: mês atual), por origem, com erros e artes novas do Story Engine |
| `GET /contas/{id}/story-engine` | Categorias do Story Engine: horários, dias, total de artes e artes novas |
| `GET /contas/{id}/clima` | Story Weather: configuração, última leitura e últimos 10 Stories |
| `GET /openapi.json` | Descrição OpenAPI desta API (não exige chave) |

Exemplo:

```bash
curl -H "Authorization: Bearer sb_SUA_CHAVE" "https://SEU-DOMINIO/api/agente/dia"
```

## Servidor MCP

Endpoint: `POST https://SEU-DOMINIO/api/mcp` (MCP via HTTP, sem estado), com o mesmo
cabeçalho `Authorization: Bearer sb_…`.

Ferramentas (todas somente leitura): `listar_contas`, `ver_dia`, `ver_erros`,
`ver_resultados`, `ver_story_engine`, `ver_clima` — espelham as rotas acima.

## Observações

- Erros do Story Engine e do Feed só ficam guardados para posts recentes; meses antes de
  2026-10 podem estar incompletos (aparece em `observacao` de `/resultados`).
- Nunca são devolvidos tokens do Instagram/Facebook nem outros segredos.
- A tabela das chaves está em `supabase/agent-api-keys.sql`.
