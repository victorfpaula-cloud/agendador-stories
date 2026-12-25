-- Conferência diária da conexão de cada conta com o Instagram (src/lib/conexao.ts).
-- Só acrescenta colunas: vazio = ainda não conferida, tudo segue como sempre foi.
--   conexao_verificada_em  última vez que a Meta respondeu sobre o acesso desta conta
--   conexao_erro           motivo, quando o acesso caiu (null = conexão boa)
--   conexao_avisada_em     quando o e-mail desta queda saiu (um só por queda)
alter table public.accounts add column if not exists conexao_verificada_em timestamptz;
alter table public.accounts add column if not exists conexao_erro text;
alter table public.accounts add column if not exists conexao_avisada_em timestamptz;
