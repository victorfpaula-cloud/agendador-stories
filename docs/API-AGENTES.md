# API para agentes de IA

Permite que um agente (como o Muse) use o Social Base sem abrir o navegador. Horários em Brasília.

Há dois tipos de chave:

- **Só leitura:** consulta agenda, erros, resultados e configurações.
- **Controle total:** também posta, agenda, edita e apaga — tudo que o app faz, **exceto** excluir conta, gerenciar chaves e conectar o Meta (login). Cada ação de escrita fica registrada em **Mais → Acesso para agentes → Ações recentes dos agentes**.

## Chave de acesso

1. No app: **Mais → Acesso para agentes → Criar chave** (dê um nome, ex.: `Muse`).
2. Escolha **Só leitura** ou **Controle total**. Copie a chave (`sb_…`). Ela aparece **uma única vez** (no banco fica só o hash).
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
| `GET /categorias/{id}/artes` | Artes de uma categoria do Story Engine: `id`, `tipo`, `url` (arquivo original), `ja_usada`, `usada_em`, `vezes_usada` (mais descansadas primeiro). O id da categoria vem de `/contas/{id}/story-engine` |
| `GET /contas/{id}/feed-recente?limite=12` | Últimos posts do feed: `do_instagram` (legenda, tipo, `link`, `url_midia`, data; lido na Meta) e `do_app`. Se a Meta não responder vem `aviso`. Não inclui Stories |
| `GET /contas/{id}/stories-datas-especiais` | Stories de Datas especiais agendados (e dos últimos 3 dias), por agendamento: `grupo_id`, `hora`, `dias` com status, `sai_mesmo_com_dia_fechado`, `url_midia`, `pode_editar` |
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
`ver_resultados`, `ver_story_engine`, `ver_artes_story_engine`, `ver_feed_recente`, `ver_stories_datas_especiais`, `ver_clima` — espelham as rotas acima.

## Controle total (escrita)

Com uma chave de controle total, o agente pode chamar as **mesmas rotas que o app usa**
(com as mesmas validações e travas, ex.: Story Weather não repete em 3h):

| Ação | Rota |
|---|---|
| Criar / editar / apagar post do Feed | `POST /api/feed-posts` · `PATCH`/`DELETE /api/feed-posts/{id}` |
| Story de Datas especiais | `POST /api/accounts/{id}/story-unico` · `DELETE /api/story-unico/{grupoId}` |
| Semana fixa | `POST /api/accounts/{id}/slots` · `PATCH`/`DELETE /api/slots/{slotId}` |
| Story Engine | `POST /api/accounts/{id}/ciclo-categorias` · `PATCH`/`DELETE /api/ciclo-categorias/{id}` · `POST /api/ciclo-categorias/{id}/horarios` · `PATCH`/`DELETE /api/ciclo-horarios/{id}` · `POST /api/ciclo-categorias/{id}/itens` · `DELETE /api/ciclo-itens/{id}` |
| Story Weather | `PUT /api/accounts/{id}/story-weather` · `POST …/story-weather/disparar` · `POST …/story-weather/itens` · `DELETE /api/story-weather-itens/{id}` |
| Dias fechados | `POST`/`DELETE /api/accounts/{id}/dias-fechados` |
| Pausar/retomar conta, Facebook | `PATCH /api/accounts/{id}` |
| Reconectar / relatório | `POST /api/accounts/{id}/reconectar` · `POST …/relatorio/enviar` |
| Enviar mídia | `POST /api/agente/upload-url` (link https público) ou `POST /api/uploads/signed-url` |

**Período de uma categoria do Story Engine:** `POST`/`PATCH` de `ciclo-categorias` aceitam `validaDe` e `validaAte` (AAAA-MM-DD, inclusivos, horário de São Paulo; `null` tira o limite). No MCP: `valida_de`/`valida_ate`. Fora do período a categoria não gera Stories; artes e horários ficam guardados.

**Reaproveitar arte do banco de imagens:** `GET /api/agente/categorias/{id}/artes` lista as artes; para agendar em Datas especiais sem baixar e subir de novo, use `POST /api/agente/reutilizar-arte` `{arte_id, conta_id}` (copia o arquivo e devolve `{url, path, mediaType}` para o campo `media` do story-unico) ou, no MCP, `agendar_story_data_especial` com `arte_id`. **Editar Story de data especial:** `PATCH /api/story-unico/{grupoId}` `{hora?, ignorarDiaFechado?}` (MCP: `editar_story_data_especial`) muda os dias que ainda não saíram. **Duplicidade:** `POST …/story-unico` responde `409` se a conta já tem Story de data especial no mesmo dia e horário (envie `permitirDuplicado: true` para agendar mesmo assim). **Leitura do dia** (`/dia`): cada item traz `url_midia` (quando o arquivo ainda existe) e, nos erros, `erro_detalhado` `{motivo, o_que_fazer}` (dia_fechado, conta_pausada, token_ou_permissao, limite_da_meta, midia_recusada, instabilidade, outro).

**Dia fechado:** um Story de Datas especiais só sai num dia fechado se for agendado com `ignorar_dia_fechado: true` (MCP) / `ignorarDiaFechado: true` (corpo do `POST /api/accounts/{id}/story-unico`). Vale só para aquele agendamento; Story Engine, Semana fixa e Clima continuam parados.

A arte precisa ser da mesma conta e o rodízio do Story Engine não muda.

Fluxo para postar com mídia: (1) `POST /api/agente/upload-url` com `{url, bucket, pasta}` →
`{url, path, mediaType}`; (2) usar isso em `media` do post. No MCP, as ferramentas de escrita
(`criar_post_feed`, `apagar_post_feed`, `disparar_story_weather`, `criar_categoria_story_engine`,
`fechar_dia`, `enviar_midia_por_url` etc.) fazem isso por você; a lista completa e os
parâmetros estão em `x-ferramentas-escrita` do `/api/agente/openapi.json`.

**Não liberado para agentes (só pelo app):** excluir conta, criar/revogar chaves e conectar o Meta.

## Observações

- Erros do Story Engine e do Feed só ficam guardados para posts recentes; meses antes de
  2026-10 podem estar incompletos (aparece em `observacao` de `/resultados`).
- Nunca são devolvidos tokens do Instagram/Facebook nem outros segredos.
- A tabela das chaves está em `supabase/agent-api-keys.sql`.
