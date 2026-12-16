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

-- Escopo da chave (29/12/2026): 'leitura' = só consultas (/api/agente e MCP de leitura);
-- 'total' = também faz o que o app faz (criar, editar, apagar, publicar).
alter table public.agent_api_keys add column if not exists escopo text not null default 'leitura' check (escopo in ('leitura','total'));

-- Registro das ações de escrita feitas por chaves de agentes.
create table if not exists public.agent_api_log (
  id bigint generated always as identity primary key,
  key_id uuid references public.agent_api_keys(id) on delete set null,
  chave_nome text,
  metodo text not null,
  caminho text not null,
  criada_em timestamptz not null default now()
);
create index if not exists agent_api_log_criada_idx on public.agent_api_log (criada_em desc);
alter table public.agent_api_log enable row level security;
