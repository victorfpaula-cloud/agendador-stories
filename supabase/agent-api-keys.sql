-- Chaves de acesso para agentes de IA (API de leitura e servidor MCP).
-- Guarda só o HASH (SHA-256) da chave; o valor completo aparece uma única vez,
-- na hora de criar, e não dá para recuperar depois. Revogar = preencher
-- revogada_em. RLS ligado e sem policies: só o servidor (service role) lê/escreve.
create table if not exists public.agent_api_keys (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  prefixo text not null,
  key_hash text not null unique,
  criada_em timestamptz not null default now(),
  ultimo_uso timestamptz,
  revogada_em timestamptz
);
alter table public.agent_api_keys enable row level security;
