-- Global anjuran sentences, one per station and outcome.
-- A save snapshots the current sentence onto the exam. Later edits do not
-- rewrite or unsign examinations that already stored a sentence.

create table public.anjuran_templates (
  station_code text not null check (station_code in ('umum', 'gigi', 'tht', 'mata')),
  outcome text not null check (outcome in ('normal', 'kelainan')),
  body text not null check (char_length(btrim(body)) between 1 and 300),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (station_code, outcome)
);

insert into public.anjuran_templates (station_code, outcome, body) values
  ('umum', 'normal', 'Tidak perlu tindak lanjut'),
  ('umum', 'kelainan', 'Perlu evaluasi sesuai temuan'),
  ('gigi', 'normal', 'Tidak perlu tindak lanjut'),
  ('gigi', 'kelainan', 'Rujuk untuk perawatan gigi'),
  ('tht', 'normal', 'Tidak perlu tindak lanjut'),
  ('tht', 'kelainan', 'Rujuk sesuai temuan pemeriksaan THT'),
  ('mata', 'normal', 'Tidak perlu tindak lanjut'),
  ('mata', 'kelainan', 'Konsultasi ke poli mata RSAL dr. Midiyato Suratani');

alter table public.anjuran_templates enable row level security;
alter table public.anjuran_templates force row level security;

create policy anjuran_templates_select on public.anjuran_templates
for select to authenticated
using (
  exists (
    select 1 from public.event_memberships m
    where m.user_id = (select auth.uid()) and m.status = 'active'
  )
);

grant select on public.anjuran_templates to authenticated;
revoke insert, update, delete on public.anjuran_templates from public, anon, authenticated;

create or replace function public.list_anjuran_templates()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
  select case
    when auth.uid() is null or not exists (
      select 1 from public.event_memberships m
      where m.user_id = auth.uid() and m.status = 'active'
    ) then null
    else coalesce((
      select jsonb_agg(jsonb_build_object(
        'station_code', t.station_code,
        'outcome', t.outcome,
        'body', t.body
      ) order by t.station_code, t.outcome)
      from public.anjuran_templates t
    ), '[]'::jsonb)
  end;
$$;

create or replace function public.set_anjuran_template(
  p_station text,
  p_outcome text,
  p_body text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_event uuid;
  v_body text := btrim(p_body);
begin
  if auth.uid() is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  select m.event_id into v_event
  from public.event_memberships m
  where m.user_id = auth.uid() and m.role = 'admin' and m.status = 'active'
  limit 1;
  if v_event is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_station not in ('umum', 'gigi', 'tht', 'mata') or p_outcome not in ('normal', 'kelainan') then
    raise exception 'bad_template' using errcode = '23514';
  end if;
  if v_body is null or char_length(v_body) < 1 or char_length(v_body) > 300 then
    raise exception 'bad_template' using errcode = '23514';
  end if;
  update public.anjuran_templates
  set body = v_body, updated_at = now(), updated_by = auth.uid()
  where station_code = p_station and outcome = p_outcome;
  if not found then
    raise exception 'not_found' using errcode = '23514';
  end if;
  insert into public.audit_events (actor_id, event_id, action, object_type, object_id)
  values (auth.uid(), v_event, 'set_anjuran_template', 'anjuran_template', null);
  return jsonb_build_object('ok', true, 'station_code', p_station, 'outcome', p_outcome, 'body', v_body);
end;
$$;

revoke all on function public.list_anjuran_templates() from public, anon;
grant execute on function public.list_anjuran_templates() to authenticated, service_role;
revoke all on function public.set_anjuran_template(text, text, text) from public, anon;
grant execute on function public.set_anjuran_template(text, text, text) to authenticated, service_role;

create or replace function public.tg_snapshot_anjuran()
returns trigger
language plpgsql
set search_path = public, pg_catalog
as $$
declare
  v_station text;
  v_body text;
begin
  if tg_op = 'UPDATE'
     and new.examiner_user_id is not null
     and new.status = 'selesai'
     and new.outcome in ('normal', 'kelainan')
     and new.verified_at is null then
    select s.code into v_station from public.event_stations s where s.id = new.station_id;
    select t.body into v_body
    from public.anjuran_templates t
    where t.station_code = v_station and t.outcome = new.outcome;
    if v_body is not null then
      new.anjuran_text := v_body;
      new.recommendation := private.recommendation_code(v_body, new.outcome);
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists examinations_snapshot_anjuran on public.examinations;
create trigger examinations_snapshot_anjuran
before insert or update on public.examinations
for each row execute function public.tg_snapshot_anjuran();

revoke all on function public.tg_snapshot_anjuran() from public, anon, authenticated;
