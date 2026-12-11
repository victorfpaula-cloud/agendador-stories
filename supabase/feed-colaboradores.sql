-- Colaboradores (collab) no post de feed (Victor pediu em 11/12/2026): o @ de até
-- 3 contas é digitado a cada publicação e o convite sai junto com o post
-- (parâmetro `collaborators` da API de publicação do Instagram). Aplicado em
-- produção (migração "feed_posts_colaboradores").
alter table public.feed_posts add column if not exists colaboradores text[] not null default '{}';
