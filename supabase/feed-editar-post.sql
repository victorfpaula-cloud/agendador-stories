-- Feed: editar um post de uma vez só (inclusive trocar a mídia) e saber desde quando
-- ele está saindo.
--
-- feed_posts.reivindicado_em: quando o motor pegou o post para publicar. Antes, "preso
-- há mais de 15 min" era medido pelo horário marcado; um post que saísse atrasado já
-- nascia "preso".
--
-- editar_post_do_feed: grava legenda, horário, contas e mídias numa transação só. O
-- motor vê o post antigo ou o novo, nunca metade de cada. Só mexe em post agendado
-- ou com erro (que volta para a fila). Conta em que o post JÁ SAIU fica intocada:
-- apagar e criar de novo faria o motor publicar outra vez nela.
--   p_midias null = não mexe nas mídias. Senão, na ordem final:
--     {"id"}                                                    fica (media_url/media_path novos são opcionais)
--     {"media_url","media_path","media_type","thumbnail_data_url"}   entra
--   Devolve 'ok', 'nao_existe' ou 'ocupado' (já saiu ou está saindo agora).
--
-- tentar_de_novo_no_feed: devolve para a fila, para sair agora, as contas escolhidas
-- (feed_post_accounts.id) de um post que deu erro. Mesmas respostas.

alter table public.feed_posts add column if not exists reivindicado_em timestamptz;

create or replace function public.editar_post_do_feed(
  p_post_id uuid,
  p_caption text,
  p_scheduled_at timestamptz,
  p_colaboradores text[],
  p_contas uuid[],
  p_midias jsonb default null,
  p_media_type text default null
)
returns text
language plpgsql
set search_path = public
as $$
declare
  v_status text;
begin
  select status into v_status from public.feed_posts where id = p_post_id for update;
  if not found then
    return 'nao_existe';
  end if;
  if v_status not in ('pending', 'error') then
    return 'ocupado';
  end if;
  if coalesce(cardinality(p_contas), 0) = 0 then
    raise exception 'Escolha ao menos uma conta.';
  end if;

  update public.feed_posts
     set caption = p_caption,
         scheduled_at = p_scheduled_at,
         colaboradores = coalesce(p_colaboradores, '{}'),
         status = 'pending',
         error_message = null,
         reivindicado_em = null
   where id = p_post_id;

  -- Contas: quem já saiu fica como está; as outras começam do zero.
  delete from public.feed_post_accounts
   where feed_post_id = p_post_id and status <> 'success' and account_id <> all (p_contas);
  update public.feed_post_accounts
     set status = 'pending', tentativas = 0, error_message = null
   where feed_post_id = p_post_id and status <> 'success';
  insert into public.feed_post_accounts (feed_post_id, account_id)
  select distinct p_post_id, c from unnest(p_contas) c
  on conflict (feed_post_id, account_id) do nothing;

  if p_midias is null then
    return 'ok';
  end if;

  if jsonb_typeof(p_midias) <> 'array' or jsonb_array_length(p_midias) not between 1 and 10 then
    raise exception 'De 1 a 10 mídias por publicação.';
  end if;

  delete from public.feed_post_media m
   where m.feed_post_id = p_post_id
     and not exists (select 1 from jsonb_array_elements(p_midias) e where (e->>'id')::uuid = m.id);

  -- Tira do caminho antes de renumerar: (feed_post_id, position) é única.
  update public.feed_post_media set position = position + 100 where feed_post_id = p_post_id;

  update public.feed_post_media m
     set position = (e.ord - 1)::smallint,
         media_url = coalesce(e.item->>'media_url', m.media_url),
         media_path = coalesce(e.item->>'media_path', m.media_path)
    from jsonb_array_elements(p_midias) with ordinality as e(item, ord)
   where m.feed_post_id = p_post_id
     and (e.item->>'id')::uuid = m.id;

  insert into public.feed_post_media (feed_post_id, position, media_url, media_path, media_type, thumbnail_data_url)
  select p_post_id, (e.ord - 1)::smallint, e.item->>'media_url', e.item->>'media_path', e.item->>'media_type', e.item->>'thumbnail_data_url'
    from jsonb_array_elements(p_midias) with ordinality as e(item, ord)
   where e.item->>'id' is null;

  -- Um id que não é deste post deixaria um buraco: melhor desfazer tudo.
  if (select count(*) from public.feed_post_media where feed_post_id = p_post_id) <> jsonb_array_length(p_midias) then
    raise exception 'Uma das mídias não é desta publicação.';
  end if;

  update public.feed_posts
     set media_type = p_media_type, share_to_feed = (p_media_type = 'REELS')
   where id = p_post_id;
  return 'ok';
end;
$$;

revoke all on function public.editar_post_do_feed(uuid, text, timestamptz, text[], uuid[], jsonb, text) from public, anon, authenticated;
grant execute on function public.editar_post_do_feed(uuid, text, timestamptz, text[], uuid[], jsonb, text) to service_role;

create or replace function public.tentar_de_novo_no_feed(p_post_id uuid, p_destinos uuid[])
returns text
language plpgsql
set search_path = public
as $$
declare
  v_status text;
begin
  select status into v_status from public.feed_posts where id = p_post_id for update;
  if not found then
    return 'nao_existe';
  end if;
  -- 'pending' também vale: com erro em duas contas, uma pode já ter voltado para a fila.
  if v_status not in ('pending', 'error') then
    return 'ocupado';
  end if;

  update public.feed_post_accounts
     set status = 'pending', tentativas = 0, error_message = null
   where feed_post_id = p_post_id and id = any (p_destinos) and status <> 'success';
  if not found then
    return 'ocupado';
  end if;

  update public.feed_posts
     set status = 'pending',
         error_message = null,
         reivindicado_em = null,
         scheduled_at = case when v_status = 'error' then now() else greatest(scheduled_at, now()) end
   where id = p_post_id;
  return 'ok';
end;
$$;

revoke all on function public.tentar_de_novo_no_feed(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.tentar_de_novo_no_feed(uuid, uuid[]) to service_role;
