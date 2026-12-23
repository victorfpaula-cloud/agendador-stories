-- Robustez dos motores (23/12/2026). Tudo aditivo: nada do que existe muda.

-- 1) Período de validade (opcional) das categorias do Story Engine.
--    Vazio = sem limite, exatamente como sempre foi. Datas de São Paulo, inclusivas.
alter table public.story_ciclo_categoria add column if not exists valida_de date;
alter table public.story_ciclo_categoria add column if not exists valida_ate date;
alter table public.story_ciclo_categoria drop constraint if exists story_ciclo_categoria_periodo_ok;
alter table public.story_ciclo_categoria add constraint story_ciclo_categoria_periodo_ok
  check (valida_de is null or valida_ate is null or valida_de <= valida_ate);

-- 2) Quando a publicação começou de verdade: permite achar Stories presos em
--    "publicando" sem confundir com um que está saindo neste momento.
alter table public.story_ciclo_posts add column if not exists reivindicado_em timestamptz;
alter table public.story_unico_posts add column if not exists reivindicado_em timestamptz;

-- 3) Falhas seguidas de cada motor (só o servidor lê/escreve).
create table if not exists public.motor_saude (
  motor text primary key,
  falhas_seguidas integer not null default 0,
  ultimo_erro text,
  avisado_em timestamptz,
  atualizado_em timestamptz not null default now()
);
alter table public.motor_saude enable row level security;

-- 4) Semana fixa: um horário preso em 'publishing' não é mais publicado de novo
--    (podia já estar no ar = Story duplicado). Só 'error' volta a tentar; o preso
--    é fechado como erro, com aviso, por src/lib/engines/publicarStoriesSemanal.ts.
create or replace function public.reivindicar_publicacao(p_slot_id uuid, p_account_id uuid, p_scheduled_for date)
returns table(reivindicado boolean, tentativas int)
language plpgsql
as $$
declare
  v_id uuid;
  v_tentativas int;
begin
  insert into public.publish_log (slot_id, account_id, scheduled_for, status, error_message, updated_at, tentativas)
  values (p_slot_id, p_account_id, p_scheduled_for, 'publishing', null, now(), 1)
  on conflict (slot_id, scheduled_for)
  do update set status = 'publishing', updated_at = now(), tentativas = public.publish_log.tentativas + 1
    where public.publish_log.status = 'error'
  returning public.publish_log.id, public.publish_log.tentativas into v_id, v_tentativas;

  if v_id is null then
    return query select false, 0;
  else
    return query select true, v_tentativas;
  end if;
end;
$$;
