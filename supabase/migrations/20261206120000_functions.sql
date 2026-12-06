-- Writes go through these functions so version checks, idempotency, and role checks cannot be skipped.
-- Apply after 20261206100000_schema.sql and 20261206110000_rls.sql.

create or replace function private.lock_exam(
  p_exam uuid,
  p_expected integer,
  p_mutation uuid,
  p_mode text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_prev_actor uuid;
  v_prev integer;
  v_event uuid;
  v_station uuid;
  v_version integer;
  v_status text;
  v_event_status text;
  v_role text;
begin
  if v_actor is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  if p_mutation is null then
    raise exception 'mutation_required' using errcode = '23514';
  end if;

  select actor_id, result_version into v_prev_actor, v_prev
  from public.mutation_receipts
  where id = p_mutation;
  if found then
    if v_prev_actor is distinct from v_actor then
      raise exception 'mutation_id_conflict' using errcode = '42501';
    end if;
    return jsonb_build_object('idempotent', true, 'version', v_prev);
  end if;

  select e.event_id, e.station_id, e.version, e.status
    into v_event, v_station, v_version, v_status
  from public.examinations e
  where e.id = p_exam
  for update;
  if not found then
    raise exception 'examination_not_found' using errcode = '42501';
  end if;

  select ev.status into v_event_status from public.events ev where ev.id = v_event;
  if v_event_status = 'closed' then
    raise exception 'event_closed' using errcode = '42501';
  end if;

  v_role := private.member_role(v_event);
  if p_mode = 'write' then
    if v_role is distinct from 'petugas' or private.member_station(v_event) is distinct from v_station then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  elsif p_mode = 'verify' then
    if v_role not in ('verifikator', 'admin') then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    if v_status not in ('selesai', 'tidak_dilakukan') then
      raise exception 'cannot_verify_incomplete' using errcode = '23514';
    end if;
  else
    raise exception 'bad_mode' using errcode = '23514';
  end if;

  if v_version is distinct from p_expected then
    raise exception 'version_conflict' using errcode = '40001';
  end if;

  return jsonb_build_object('idempotent', false, 'version', v_version, 'event_id', v_event, 'station_id', v_station);
end;
$$;

create or replace function private.commit_version(
  p_exam uuid,
  p_mutation uuid,
  p_expected integer,
  p_clear boolean
) returns integer
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_clear then
    update public.examinations
      set version = version + 1,
          updated_at = now(),
          verified_at = null,
          verified_by = null
      where id = p_exam and version = p_expected;
  else
    update public.examinations
      set version = version + 1, updated_at = now()
      where id = p_exam and version = p_expected;
  end if;
  if not found then
    raise exception 'version_conflict' using errcode = '40001';
  end if;
  insert into public.mutation_receipts (id, actor_id, examination_id, result_version)
  values (p_mutation, auth.uid(), p_exam, p_expected + 1);
  return p_expected + 1;
end;
$$;

create or replace function private.idempotent_hit(p_mutation uuid)
returns integer
language sql
security definer
set search_path = public
as $$
  select result_version from public.mutation_receipts
  where id = p_mutation and actor_id = auth.uid();
$$;

revoke all on function private.lock_exam(uuid, integer, uuid, text) from public, anon, authenticated;
revoke all on function private.commit_version(uuid, uuid, integer, boolean) from public, anon, authenticated;
revoke all on function private.idempotent_hit(uuid) from public, anon, authenticated;

create or replace function public.create_event(
  p_name text,
  p_activity_kind text,
  p_location text,
  p_event_date date,
  p_institution_name text,
  p_school_name text,
  p_notes text
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid := gen_random_uuid();
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.event_memberships m
    where m.user_id = v_actor and m.role = 'admin' and m.status = 'active'
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into public.events (id, name, activity_kind, location, event_date, status, institution_name, school_name, notes, created_by)
  values (v_id, p_name, p_activity_kind, p_location, p_event_date, 'draft', p_institution_name, p_school_name, p_notes, v_actor);
  insert into public.event_stations (event_id, code, name, sort_order, required) values
    (v_id, 'umum', 'Umum', 1, true),
    (v_id, 'gigi', 'Gigi dan mulut', 2, true),
    (v_id, 'tht', 'THT', 3, true),
    (v_id, 'mata', 'Mata', 4, true);
  insert into public.event_groups (event_id, code, label, sort_order) values
    (v_id, 'A', 'Kelompok A', 1),
    (v_id, 'B', 'Kelompok B', 2),
    (v_id, 'C', 'Kelompok C', 3),
    (v_id, 'D', 'Kelompok D', 4);
  insert into public.event_memberships (event_id, user_id, role, status)
  values (v_id, v_actor, 'admin', 'active');
  return v_id;
end;
$$;

create or replace function public.add_class(p_event_id uuid, p_name text, p_sort integer)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid := gen_random_uuid();
begin
  if private.member_role(p_event_id) is distinct from 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into public.event_classes (id, event_id, name, sort_order)
  values (v_id, p_event_id, btrim(p_name), p_sort);
  return v_id;
end;
$$;

create or replace function public.add_membership(
  p_event_id uuid,
  p_user_id uuid,
  p_role text,
  p_station_code text,
  p_full_name text
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid := gen_random_uuid();
  v_station uuid;
begin
  if auth.uid() is null or private.member_role(p_event_id) is distinct from 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'self_membership_forbidden' using errcode = '42501';
  end if;
  if p_role not in ('admin', 'registrasi', 'petugas', 'verifikator', 'koordinator', 'petugas_cetak') then
    raise exception 'bad_role' using errcode = '23514';
  end if;
  if p_role = 'petugas' then
    select id into v_station from public.event_stations
    where event_id = p_event_id and code = p_station_code;
    if v_station is null then
      raise exception 'station_not_found' using errcode = '23514';
    end if;
  elsif p_station_code is not null then
    raise exception 'station_not_allowed' using errcode = '23514';
  end if;
  if not exists (select 1 from auth.users where id = p_user_id) then
    raise exception 'user_not_found' using errcode = '23514';
  end if;
  insert into public.staff_profiles (user_id, full_name)
  values (p_user_id, p_full_name)
  on conflict (user_id) do update set full_name = excluded.full_name;
  insert into public.event_memberships (id, event_id, user_id, role, station_id, status)
  values (v_id, p_event_id, p_user_id, p_role, v_station, 'active');
  return v_id;
end;
$$;

create or replace function public.revoke_membership(p_membership_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event uuid;
  v_user uuid;
begin
  select event_id, user_id into v_event, v_user
  from public.event_memberships where id = p_membership_id;
  if v_event is null or private.member_role(v_event) is distinct from 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_user = auth.uid() then
    raise exception 'self_membership_forbidden' using errcode = '42501';
  end if;
  update public.event_memberships set status = 'revoked' where id = p_membership_id;
end;
$$;

create or replace function public.ensure_examination(p_participant_id uuid, p_station_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event uuid;
  v_station uuid;
  v_id uuid;
  v_version integer;
  v_status text;
begin
  if auth.uid() is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  select p.event_id, s.id into v_event, v_station
  from public.participants p
  join public.event_stations s on s.event_id = p.event_id and s.code = p_station_code
  where p.id = p_participant_id;
  if v_event is null then
    raise exception 'not_found' using errcode = '42501';
  end if;
  if (select status from public.events where id = v_event) = 'closed' then
    raise exception 'event_closed' using errcode = '42501';
  end if;
  if private.member_role(v_event) is distinct from 'petugas'
     or private.member_station(v_event) is distinct from v_station then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into public.examinations (event_id, participant_id, station_id, examiner_user_id)
  values (v_event, p_participant_id, v_station, auth.uid())
  on conflict (participant_id, station_id) do nothing;
  select id, version, status into v_id, v_version, v_status
  from public.examinations
  where participant_id = p_participant_id and station_id = v_station;
  return jsonb_build_object('ok', true, 'id', v_id, 'version', v_version, 'status', v_status);
end;
$$;

create or replace function public.save_general(
  p_examination_id uuid,
  p_expected_version integer,
  p_mutation_id uuid,
  p_weight numeric,
  p_height numeric,
  p_complaint text,
  p_physical text,
  p_other text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lock jsonb;
  v_version integer;
begin
  v_lock := private.lock_exam(p_examination_id, p_expected_version, p_mutation_id, 'write');
  if (v_lock->>'idempotent')::boolean then
    return jsonb_build_object('ok', true, 'idempotent', true, 'version', (v_lock->>'version')::integer);
  end if;
  insert into public.general_results (examination_id, weight_kg, height_cm, complaint, physical_findings, other_findings)
  values (p_examination_id, p_weight, p_height, p_complaint, p_physical, p_other)
  on conflict (examination_id) do update set
    weight_kg = excluded.weight_kg,
    height_cm = excluded.height_cm,
    complaint = excluded.complaint,
    physical_findings = excluded.physical_findings,
    other_findings = excluded.other_findings;
  v_version := private.commit_version(p_examination_id, p_mutation_id, p_expected_version, true);
  return jsonb_build_object('ok', true, 'idempotent', false, 'version', v_version);
exception
  when unique_violation then
    select private.idempotent_hit(p_mutation_id) into v_version;
    if v_version is not null then
      return jsonb_build_object('ok', true, 'idempotent', true, 'version', v_version);
    end if;
    raise;
end;
$$;

create or replace function private.insert_finding(p_exam uuid, p_finding jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fdi smallint;
  v_loc text := p_finding->>'location';
begin
  if p_finding ? 'fdi' and jsonb_typeof(p_finding->'fdi') = 'number' then
    v_fdi := (p_finding->>'fdi')::smallint;
  end if;
  if v_loc = 'gigi' and v_fdi is not null then
    insert into public.dental_tooth_status (examination_id, fdi, presence)
    values (p_exam, v_fdi, 'ada')
    on conflict (examination_id, fdi) do nothing;
  end if;
  insert into public.dental_findings (
    examination_id, finding_code, location_type, fdi, sextant, anatomical_site,
    filling_has_caries, hygiene, malocclusion, lesion, detail
  ) values (
    p_exam,
    p_finding->>'code',
    v_loc,
    v_fdi,
    nullif(p_finding->>'sextant', ''),
    nullif(p_finding->>'site', ''),
    case when jsonb_typeof(p_finding->'filling_has_caries') = 'boolean' then (p_finding->>'filling_has_caries')::boolean else null end,
    nullif(p_finding->>'hygiene', ''),
    nullif(p_finding->>'malocclusion', ''),
    nullif(p_finding->>'lesion', ''),
    nullif(p_finding->>'detail', '')
  );
end;
$$;

revoke all on function private.insert_finding(uuid, jsonb) from public, anon, authenticated;

create or replace function public.save_dental_finding(
  p_examination_id uuid,
  p_expected_version integer,
  p_mutation_id uuid,
  p_finding jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lock jsonb;
  v_version integer;
begin
  v_lock := private.lock_exam(p_examination_id, p_expected_version, p_mutation_id, 'write');
  if (v_lock->>'idempotent')::boolean then
    return jsonb_build_object('ok', true, 'idempotent', true, 'version', (v_lock->>'version')::integer);
  end if;
  perform private.insert_finding(p_examination_id, p_finding);
  v_version := private.commit_version(p_examination_id, p_mutation_id, p_expected_version, true);
  return jsonb_build_object('ok', true, 'idempotent', false, 'version', v_version);
exception
  when unique_violation then
    select private.idempotent_hit(p_mutation_id) into v_version;
    if v_version is not null then
      return jsonb_build_object('ok', true, 'idempotent', true, 'version', v_version);
    end if;
    raise exception 'duplicate_finding' using errcode = '23505';
end;
$$;

create or replace function public.save_dental_finding_on_teeth(
  p_examination_id uuid,
  p_expected_version integer,
  p_mutation_id uuid,
  p_finding jsonb,
  p_fdis integer[]
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lock jsonb;
  v_version integer;
  v_fdi integer;
begin
  v_lock := private.lock_exam(p_examination_id, p_expected_version, p_mutation_id, 'write');
  if (v_lock->>'idempotent')::boolean then
    return jsonb_build_object('ok', true, 'idempotent', true, 'version', (v_lock->>'version')::integer);
  end if;
  if p_fdis is null or cardinality(p_fdis) = 0 then
    raise exception 'invalid_shape' using errcode = '23514';
  end if;
  foreach v_fdi in array p_fdis loop
    perform private.insert_finding(p_examination_id, p_finding || jsonb_build_object('location', 'gigi', 'fdi', v_fdi));
  end loop;
  v_version := private.commit_version(p_examination_id, p_mutation_id, p_expected_version, true);
  return jsonb_build_object('ok', true, 'idempotent', false, 'version', v_version);
exception
  when unique_violation then
    select private.idempotent_hit(p_mutation_id) into v_version;
    if v_version is not null then
      return jsonb_build_object('ok', true, 'idempotent', true, 'version', v_version);
    end if;
    raise exception 'duplicate_finding' using errcode = '23505';
end;
$$;

create or replace function public.update_dental_finding(
  p_finding_id uuid,
  p_expected_version integer,
  p_mutation_id uuid,
  p_finding jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_exam uuid;
  v_lock jsonb;
  v_version integer;
  v_fdi smallint;
  v_loc text;
begin
  select examination_id into v_exam from public.dental_findings where id = p_finding_id;
  if v_exam is null then
    raise exception 'not_found' using errcode = '42501';
  end if;
  v_lock := private.lock_exam(v_exam, p_expected_version, p_mutation_id, 'write');
  if (v_lock->>'idempotent')::boolean then
    return jsonb_build_object('ok', true, 'idempotent', true, 'version', (v_lock->>'version')::integer);
  end if;
  v_loc := p_finding->>'location';
  if p_finding ? 'fdi' and jsonb_typeof(p_finding->'fdi') = 'number' then
    v_fdi := (p_finding->>'fdi')::smallint;
  end if;
  if v_loc = 'gigi' and v_fdi is not null then
    insert into public.dental_tooth_status (examination_id, fdi, presence)
    values (v_exam, v_fdi, 'ada')
    on conflict (examination_id, fdi) do nothing;
  end if;
  update public.dental_findings set
    finding_code = p_finding->>'code',
    location_type = v_loc,
    fdi = v_fdi,
    sextant = nullif(p_finding->>'sextant', ''),
    anatomical_site = nullif(p_finding->>'site', ''),
    filling_has_caries = case when jsonb_typeof(p_finding->'filling_has_caries') = 'boolean' then (p_finding->>'filling_has_caries')::boolean else null end,
    hygiene = nullif(p_finding->>'hygiene', ''),
    malocclusion = nullif(p_finding->>'malocclusion', ''),
    lesion = nullif(p_finding->>'lesion', ''),
    detail = nullif(p_finding->>'detail', '')
  where id = p_finding_id;
  v_version := private.commit_version(v_exam, p_mutation_id, p_expected_version, true);
  return jsonb_build_object('ok', true, 'idempotent', false, 'version', v_version);
exception
  when unique_violation then
    select private.idempotent_hit(p_mutation_id) into v_version;
    if v_version is not null then
      return jsonb_build_object('ok', true, 'idempotent', true, 'version', v_version);
    end if;
    raise exception 'duplicate_finding' using errcode = '23505';
end;
$$;

create or replace function public.delete_dental_finding(
  p_finding_id uuid,
  p_expected_version integer,
  p_mutation_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_exam uuid;
  v_lock jsonb;
  v_version integer;
begin
  select examination_id into v_exam from public.dental_findings where id = p_finding_id;
  if v_exam is null then
    raise exception 'not_found' using errcode = '42501';
  end if;
  v_lock := private.lock_exam(v_exam, p_expected_version, p_mutation_id, 'write');
  if (v_lock->>'idempotent')::boolean then
    return jsonb_build_object('ok', true, 'idempotent', true, 'version', (v_lock->>'version')::integer);
  end if;
  delete from public.dental_findings where id = p_finding_id;
  perform public.recompute_dental_meta(v_exam);
  v_version := private.commit_version(v_exam, p_mutation_id, p_expected_version, true);
  return jsonb_build_object('ok', true, 'idempotent', false, 'version', v_version);
exception
  when unique_violation then
    select private.idempotent_hit(p_mutation_id) into v_version;
    if v_version is not null then
      return jsonb_build_object('ok', true, 'idempotent', true, 'version', v_version);
    end if;
    raise;
end;
$$;

create or replace function public.save_tooth_status(
  p_examination_id uuid,
  p_expected_version integer,
  p_mutation_id uuid,
  p_fdi integer,
  p_presence text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lock jsonb;
  v_version integer;
begin
  v_lock := private.lock_exam(p_examination_id, p_expected_version, p_mutation_id, 'write');
  if (v_lock->>'idempotent')::boolean then
    return jsonb_build_object('ok', true, 'idempotent', true, 'version', (v_lock->>'version')::integer);
  end if;
  if not public.is_valid_fdi(p_fdi) then
    raise exception 'invalid_fdi' using errcode = '23514';
  end if;
  insert into public.dental_tooth_status (examination_id, fdi, presence)
  values (p_examination_id, p_fdi::smallint, p_presence)
  on conflict (examination_id, fdi) do update set presence = excluded.presence;
  v_version := private.commit_version(p_examination_id, p_mutation_id, p_expected_version, true);
  return jsonb_build_object('ok', true, 'idempotent', false, 'version', v_version);
exception
  when unique_violation then
    select private.idempotent_hit(p_mutation_id) into v_version;
    if v_version is not null then
      return jsonb_build_object('ok', true, 'idempotent', true, 'version', v_version);
    end if;
    raise;
end;
$$;

create or replace function public.record_explicit_normal(
  p_examination_id uuid,
  p_expected_version integer,
  p_mutation_id uuid,
  p_fdis integer[]
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lock jsonb;
  v_version integer;
  v_fdi integer;
begin
  v_lock := private.lock_exam(p_examination_id, p_expected_version, p_mutation_id, 'write');
  if (v_lock->>'idempotent')::boolean then
    return jsonb_build_object('ok', true, 'idempotent', true, 'version', (v_lock->>'version')::integer);
  end if;
  if p_fdis is null or cardinality(p_fdis) = 0 then
    raise exception 'invalid_shape' using errcode = '23514';
  end if;
  foreach v_fdi in array p_fdis loop
    if not public.is_valid_fdi(v_fdi) then
      raise exception 'invalid_fdi' using errcode = '23514';
    end if;
    insert into public.dental_tooth_status (examination_id, fdi, presence)
    values (p_examination_id, v_fdi::smallint, 'ada')
    on conflict (examination_id, fdi) do nothing;
  end loop;
  insert into public.dental_exam_meta (examination_id, explicit_normal_recorded)
  values (p_examination_id, true)
  on conflict (examination_id) do update set explicit_normal_recorded = true;
  v_version := private.commit_version(p_examination_id, p_mutation_id, p_expected_version, true);
  return jsonb_build_object('ok', true, 'idempotent', false, 'version', v_version);
exception
  when unique_violation then
    select private.idempotent_hit(p_mutation_id) into v_version;
    if v_version is not null then
      return jsonb_build_object('ok', true, 'idempotent', true, 'version', v_version);
    end if;
    raise;
end;
$$;

create or replace function public.set_protocol_complete(
  p_examination_id uuid,
  p_expected_version integer,
  p_mutation_id uuid,
  p_complete boolean
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lock jsonb;
  v_version integer;
begin
  v_lock := private.lock_exam(p_examination_id, p_expected_version, p_mutation_id, 'write');
  if (v_lock->>'idempotent')::boolean then
    return jsonb_build_object('ok', true, 'idempotent', true, 'version', (v_lock->>'version')::integer);
  end if;
  insert into public.dental_exam_meta (examination_id, protocol_complete)
  values (p_examination_id, p_complete)
  on conflict (examination_id) do update set protocol_complete = excluded.protocol_complete;
  v_version := private.commit_version(p_examination_id, p_mutation_id, p_expected_version, true);
  return jsonb_build_object('ok', true, 'idempotent', false, 'version', v_version);
exception
  when unique_violation then
    select private.idempotent_hit(p_mutation_id) into v_version;
    if v_version is not null then
      return jsonb_build_object('ok', true, 'idempotent', true, 'version', v_version);
    end if;
    raise;
end;
$$;

create or replace function public.set_oral_hygiene(
  p_examination_id uuid,
  p_expected_version integer,
  p_mutation_id uuid,
  p_hygiene text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lock jsonb;
  v_version integer;
begin
  v_lock := private.lock_exam(p_examination_id, p_expected_version, p_mutation_id, 'write');
  if (v_lock->>'idempotent')::boolean then
    return jsonb_build_object('ok', true, 'idempotent', true, 'version', (v_lock->>'version')::integer);
  end if;
  delete from public.dental_findings
  where examination_id = p_examination_id and finding_code = 'kebersihan_mulut';
  insert into public.dental_findings (examination_id, finding_code, location_type, hygiene)
  values (p_examination_id, 'kebersihan_mulut', 'menyeluruh', p_hygiene);
  perform public.recompute_dental_meta(p_examination_id);
  v_version := private.commit_version(p_examination_id, p_mutation_id, p_expected_version, true);
  return jsonb_build_object('ok', true, 'idempotent', false, 'version', v_version);
exception
  when unique_violation then
    select private.idempotent_hit(p_mutation_id) into v_version;
    if v_version is not null then
      return jsonb_build_object('ok', true, 'idempotent', true, 'version', v_version);
    end if;
    raise;
end;
$$;

create or replace function public.upsert_ent(
  p_examination_id uuid,
  p_expected_version integer,
  p_mutation_id uuid,
  p_payload jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lock jsonb;
  v_version integer;
  v_item jsonb;
begin
  v_lock := private.lock_exam(p_examination_id, p_expected_version, p_mutation_id, 'write');
  if (v_lock->>'idempotent')::boolean then
    return jsonb_build_object('ok', true, 'idempotent', true, 'version', (v_lock->>'version')::integer);
  end if;
  insert into public.ent_results (
    examination_id, hearing_performed, hearing_method, hearing_right, hearing_left, hearing_impression, notes
  ) values (
    p_examination_id,
    coalesce((p_payload->>'hearing_performed')::boolean, false),
    nullif(p_payload->>'hearing_method', ''),
    nullif(p_payload->>'hearing_right', ''),
    nullif(p_payload->>'hearing_left', ''),
    coalesce(nullif(p_payload->>'hearing_impression', ''), 'tidak_dilakukan'),
    nullif(p_payload->>'notes', '')
  )
  on conflict (examination_id) do update set
    hearing_performed = excluded.hearing_performed,
    hearing_method = excluded.hearing_method,
    hearing_right = excluded.hearing_right,
    hearing_left = excluded.hearing_left,
    hearing_impression = excluded.hearing_impression,
    notes = excluded.notes;
  delete from public.ent_findings where examination_id = p_examination_id;
  for v_item in select * from jsonb_array_elements(coalesce(p_payload->'findings', '[]'::jsonb))
  loop
    insert into public.ent_findings (examination_id, code, side, detail)
    values (p_examination_id, v_item->>'code', v_item->>'side', nullif(v_item->>'detail', ''));
  end loop;
  v_version := private.commit_version(p_examination_id, p_mutation_id, p_expected_version, true);
  return jsonb_build_object('ok', true, 'idempotent', false, 'version', v_version);
exception
  when unique_violation then
    select private.idempotent_hit(p_mutation_id) into v_version;
    if v_version is not null then
      return jsonb_build_object('ok', true, 'idempotent', true, 'version', v_version);
    end if;
    raise;
end;
$$;

create or replace function public.upsert_eye(
  p_examination_id uuid,
  p_expected_version integer,
  p_mutation_id uuid,
  p_payload jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lock jsonb;
  v_version integer;
  v_item jsonb;
begin
  v_lock := private.lock_exam(p_examination_id, p_expected_version, p_mutation_id, 'write');
  if (v_lock->>'idempotent')::boolean then
    return jsonb_build_object('ok', true, 'idempotent', true, 'version', (v_lock->>'version')::integer);
  end if;
  insert into public.eye_results (
    examination_id, method, distance_m, correction, visus_od, visus_os,
    refraction_performed, refraction_od, refraction_os, notes
  ) values (
    p_examination_id,
    nullif(p_payload->>'method', ''),
    nullif(p_payload->>'distance_m', '')::numeric,
    nullif(p_payload->>'correction', ''),
    nullif(p_payload->>'visus_od', ''),
    nullif(p_payload->>'visus_os', ''),
    coalesce((p_payload->>'refraction_performed')::boolean, false),
    nullif(p_payload->>'refraction_od', ''),
    nullif(p_payload->>'refraction_os', ''),
    nullif(p_payload->>'notes', '')
  )
  on conflict (examination_id) do update set
    method = excluded.method,
    distance_m = excluded.distance_m,
    correction = excluded.correction,
    visus_od = excluded.visus_od,
    visus_os = excluded.visus_os,
    refraction_performed = excluded.refraction_performed,
    refraction_od = excluded.refraction_od,
    refraction_os = excluded.refraction_os,
    notes = excluded.notes;
  delete from public.eye_findings where examination_id = p_examination_id;
  for v_item in select * from jsonb_array_elements(coalesce(p_payload->'findings', '[]'::jsonb))
  loop
    insert into public.eye_findings (examination_id, code, side, detail)
    values (p_examination_id, v_item->>'code', v_item->>'side', nullif(v_item->>'detail', ''));
  end loop;
  v_version := private.commit_version(p_examination_id, p_mutation_id, p_expected_version, true);
  return jsonb_build_object('ok', true, 'idempotent', false, 'version', v_version);
exception
  when unique_violation then
    select private.idempotent_hit(p_mutation_id) into v_version;
    if v_version is not null then
      return jsonb_build_object('ok', true, 'idempotent', true, 'version', v_version);
    end if;
    raise;
end;
$$;

create or replace function public.set_exam_workflow(
  p_examination_id uuid,
  p_expected_version integer,
  p_mutation_id uuid,
  p_status text,
  p_outcome text,
  p_recommendation text,
  p_not_done_reason text,
  p_normal_explicit boolean
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lock jsonb;
  v_version integer;
  v_code text;
begin
  v_lock := private.lock_exam(p_examination_id, p_expected_version, p_mutation_id, 'write');
  if (v_lock->>'idempotent')::boolean then
    return jsonb_build_object('ok', true, 'idempotent', true, 'version', (v_lock->>'version')::integer);
  end if;
  select s.code into v_code
  from public.examinations e
  join public.event_stations s on s.id = e.station_id
  where e.id = p_examination_id;

  if p_status = 'selesai' and p_outcome = 'normal' then
    if p_normal_explicit is distinct from true then
      raise exception 'normal_must_be_explicit' using errcode = '23514';
    end if;
    if v_code = 'umum' and not exists (
      select 1 from public.general_results g
      where g.examination_id = p_examination_id
        and g.weight_kg is not null and g.height_cm is not null
        and g.complaint is not null and char_length(btrim(g.complaint)) > 0
    ) then
      raise exception 'umum_incomplete_for_normal' using errcode = '23514';
    end if;
    if v_code = 'gigi' then
      if not exists (
        select 1 from public.dental_exam_meta m
        where m.examination_id = p_examination_id and m.explicit_normal_recorded
      ) then
        raise exception 'explicit_normal_required' using errcode = '23514';
      end if;
      if exists (
        select 1 from public.dental_findings f
        where f.examination_id = p_examination_id and f.finding_code <> 'kebersihan_mulut'
      ) or exists (
        select 1 from public.dental_findings f
        where f.examination_id = p_examination_id
          and f.finding_code = 'kebersihan_mulut' and f.hygiene is distinct from 'baik'
      ) then
        raise exception 'dental_findings_block_normal' using errcode = '23514';
      end if;
    end if;
    if v_code = 'tht' then
      if not exists (select 1 from public.ent_results r where r.examination_id = p_examination_id) then
        raise exception 'ent_incomplete' using errcode = '23514';
      end if;
      if exists (select 1 from public.ent_findings f where f.examination_id = p_examination_id)
         or exists (
           select 1 from public.ent_results r
           where r.examination_id = p_examination_id and r.hearing_impression = 'kelainan'
         ) then
        raise exception 'ent_findings_block_normal' using errcode = '23514';
      end if;
    end if;
    if v_code = 'mata' then
      if not exists (
        select 1 from public.eye_results r
        where r.examination_id = p_examination_id and r.visus_od is not null and r.visus_os is not null
      ) then
        raise exception 'visus_required_for_normal' using errcode = '23514';
      end if;
      if exists (select 1 from public.eye_findings f where f.examination_id = p_examination_id) then
        raise exception 'eye_findings_block_normal' using errcode = '23514';
      end if;
    end if;
  end if;

  if p_status = 'selesai' and p_outcome = 'kelainan' then
    if v_code = 'umum' and not exists (
      select 1 from public.general_results g
      where g.examination_id = p_examination_id
        and (
          (g.complaint is not null and char_length(btrim(g.complaint)) > 0)
          or (g.physical_findings is not null and char_length(btrim(g.physical_findings)) > 0)
          or (g.other_findings is not null and char_length(btrim(g.other_findings)) > 0)
        )
    ) then
      raise exception 'kelainan_needs_note' using errcode = '23514';
    end if;
    if v_code = 'gigi' and not exists (
      select 1 from public.dental_findings f where f.examination_id = p_examination_id
    ) then
      raise exception 'kelainan_needs_finding' using errcode = '23514';
    end if;
    if v_code = 'tht' and not exists (
      select 1 from public.ent_findings f where f.examination_id = p_examination_id
    ) and not exists (
      select 1 from public.ent_results r
      where r.examination_id = p_examination_id and r.hearing_impression = 'kelainan'
    ) then
      raise exception 'kelainan_needs_finding' using errcode = '23514';
    end if;
    if v_code = 'mata' and not exists (
      select 1 from public.eye_findings f where f.examination_id = p_examination_id
    ) then
      raise exception 'kelainan_needs_finding' using errcode = '23514';
    end if;
  end if;

  update public.examinations set
    status = p_status,
    outcome = p_outcome,
    recommendation = case when p_status = 'selesai' then p_recommendation else null end,
    not_done_reason = case when p_status = 'tidak_dilakukan' then p_not_done_reason else null end,
    normal_explicit = case when p_status = 'selesai' and p_outcome = 'normal' then true else false end,
    verified_at = null,
    verified_by = null,
    examiner_user_id = auth.uid(),
    version = version + 1,
    updated_at = now()
  where id = p_examination_id and version = p_expected_version;
  if not found then
    raise exception 'version_conflict' using errcode = '40001';
  end if;
  insert into public.mutation_receipts (id, actor_id, examination_id, result_version)
  values (p_mutation_id, auth.uid(), p_examination_id, p_expected_version + 1);
  perform public.recompute_dental_meta(p_examination_id);
  return jsonb_build_object('ok', true, 'idempotent', false, 'version', p_expected_version + 1);
exception
  when unique_violation then
    select private.idempotent_hit(p_mutation_id) into v_version;
    if v_version is not null then
      return jsonb_build_object('ok', true, 'idempotent', true, 'version', v_version);
    end if;
    raise;
end;
$$;

create or replace function public.verify_examination(
  p_examination_id uuid,
  p_expected_version integer,
  p_mutation_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lock jsonb;
  v_version integer;
begin
  v_lock := private.lock_exam(p_examination_id, p_expected_version, p_mutation_id, 'verify');
  if (v_lock->>'idempotent')::boolean then
    return jsonb_build_object('ok', true, 'idempotent', true, 'version', (v_lock->>'version')::integer);
  end if;
  update public.examinations set
    verified_by = auth.uid(),
    verified_at = now(),
    version = version + 1,
    updated_at = now()
  where id = p_examination_id and version = p_expected_version;
  if not found then
    raise exception 'version_conflict' using errcode = '40001';
  end if;
  insert into public.mutation_receipts (id, actor_id, examination_id, result_version)
  values (p_mutation_id, auth.uid(), p_examination_id, p_expected_version + 1);
  return jsonb_build_object('ok', true, 'idempotent', false, 'version', p_expected_version + 1);
exception
  when unique_violation then
    select private.idempotent_hit(p_mutation_id) into v_version;
    if v_version is not null then
      return jsonb_build_object('ok', true, 'idempotent', true, 'version', v_version);
    end if;
    raise;
end;
$$;

create or replace function public.dashboard_aggregate(p_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role text := private.member_role(p_event_id);
begin
  if v_role is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return (
    with required as (
      select id, code, sort_order from public.event_stations where event_id = p_event_id and required
    ),
    reg as (
      select count(*)::int as n from public.participants where event_id = p_event_id
    ),
    done as (
      select e.participant_id
      from public.examinations e
      join required r on r.id = e.station_id
      where e.event_id = p_event_id and e.status in ('selesai', 'tidak_dilakukan')
      group by e.participant_id
      having count(*) = (select count(*) from required)
    ),
    approved as (
      select e.participant_id
      from public.examinations e
      join required r on r.id = e.station_id
      where e.event_id = p_event_id
        and e.status in ('selesai', 'tidak_dilakukan')
        and e.verified_at is not null
      group by e.participant_id
      having count(*) = (select count(*) from required)
    )
    select jsonb_build_object(
      'registered', (select n from reg),
      'complete_all', (select count(*)::int from done),
      'ready_to_print', (select count(*)::int from approved),
      'incomplete', (select n from reg) - (select count(*)::int from done),
      'by_station', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'code', r.code,
          'selesai', (select count(*)::int from public.examinations e where e.event_id = p_event_id and e.station_id = r.id and e.status = 'selesai'),
          'dalam_proses', (select count(*)::int from public.examinations e where e.event_id = p_event_id and e.station_id = r.id and e.status = 'dalam_proses'),
          'tidak_dilakukan', (select count(*)::int from public.examinations e where e.event_id = p_event_id and e.station_id = r.id and e.status = 'tidak_dilakukan'),
          'belum', (select n from reg) - (select count(*)::int from public.examinations e where e.event_id = p_event_id and e.station_id = r.id and e.status in ('selesai', 'dalam_proses', 'tidak_dilakukan'))
        ) order by r.sort_order), '[]'::jsonb)
        from required r
      ),
      'by_class', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'name', c.name,
          'sort', c.sort_order,
          'registered', c.registered,
          'complete', c.complete
        ) order by c.sort_order), '[]'::jsonb)
        from (
          select cl.name, cl.sort_order,
            count(p.id)::int as registered,
            count(p.id) filter (where p.id in (select participant_id from done))::int as complete
          from public.event_classes cl
          left join public.participants p on p.class_id = cl.id
          where cl.event_id = p_event_id
          group by cl.name, cl.sort_order
        ) c
      ),
      'by_group', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'code', g.code,
          'registered', g.registered,
          'complete', g.complete
        ) order by g.sort_order), '[]'::jsonb)
        from (
          select gr.code, gr.sort_order,
            count(p.id)::int as registered,
            count(p.id) filter (where p.id in (select participant_id from done))::int as complete
          from public.event_groups gr
          left join public.participants p on p.group_id = gr.id
          where gr.event_id = p_event_id
          group by gr.code, gr.sort_order
        ) g
      ),
      'findings', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'station', x.station, 'code', x.code, 'numerator', x.numerator, 'denominator', x.denominator
        )), '[]'::jsonb)
        from (
          select 'gigi'::text as station, f.finding_code as code,
            count(distinct e.participant_id)::int as numerator,
            (select count(distinct e2.participant_id)::int
              from public.examinations e2
              join public.event_stations s2 on s2.id = e2.station_id
              where e2.event_id = p_event_id and s2.code = 'gigi' and e2.status = 'selesai') as denominator
          from public.dental_findings f
          join public.examinations e on e.id = f.examination_id
          where e.event_id = p_event_id and e.status = 'selesai'
          group by f.finding_code
          union all
          select 'tht', f.code, count(distinct e.participant_id)::int,
            (select count(distinct e2.participant_id)::int
              from public.examinations e2
              join public.event_stations s2 on s2.id = e2.station_id
              where e2.event_id = p_event_id and s2.code = 'tht' and e2.status = 'selesai')
          from public.ent_findings f
          join public.examinations e on e.id = f.examination_id
          where e.event_id = p_event_id and e.status = 'selesai'
          group by f.code
          union all
          select 'mata', f.code, count(distinct e.participant_id)::int,
            (select count(distinct e2.participant_id)::int
              from public.examinations e2
              join public.event_stations s2 on s2.id = e2.station_id
              where e2.event_id = p_event_id and s2.code = 'mata' and e2.status = 'selesai')
          from public.eye_findings f
          join public.examinations e on e.id = f.examination_id
          where e.event_id = p_event_id and e.status = 'selesai'
          group by f.code
        ) x
      ),
      'dental_index', jsonb_build_object(
        'lengkap', (select count(*)::int from public.dental_exam_meta m join public.examinations e on e.id = m.examination_id where e.event_id = p_event_id and m.index_status = 'lengkap'),
        'parsial', (select count(*)::int from public.dental_exam_meta m join public.examinations e on e.id = m.examination_id where e.event_id = p_event_id and m.index_status = 'parsial'),
        'mean_dmft', (select round(avg(m.dmft_total)::numeric, 2) from public.dental_exam_meta m join public.examinations e on e.id = m.examination_id where e.event_id = p_event_id and m.index_status = 'lengkap'),
        'mean_dmft_permanent', (select round(avg(m.perm_total)::numeric, 2) from public.dental_exam_meta m join public.examinations e on e.id = m.examination_id where e.event_id = p_event_id and m.index_status = 'lengkap')
      )
    )
  );
end;
$$;

create or replace function public.incomplete_participants(p_event_id uuid)
returns table (
  participant_id uuid,
  participant_no text,
  full_name text,
  class_name text,
  group_code text,
  missing_stations text[]
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := private.member_role(p_event_id);
  v_station uuid := private.member_station(p_event_id);
begin
  if v_role not in ('admin', 'registrasi', 'verifikator', 'petugas') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select p.id, p.participant_no, p.full_name, c.name, g.code,
    array_agg(s.code order by s.sort_order)
  from public.participants p
  join public.event_classes c on c.id = p.class_id
  join public.event_groups g on g.id = p.group_id
  join public.event_stations s on s.event_id = p.event_id and s.required
  left join public.examinations e on e.participant_id = p.id and e.station_id = s.id
  where p.event_id = p_event_id
    and (e.id is null or e.status not in ('selesai', 'tidak_dilakukan'))
    and (v_role <> 'petugas' or s.id = v_station)
  group by p.id, p.participant_no, p.full_name, c.name, c.sort_order, g.code
  order by c.sort_order, p.participant_no;
end;
$$;

create or replace function public.participant_report_approved(p_participant_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_event uuid;
begin
  select event_id into v_event from public.participants where id = p_participant_id;
  if v_event is null or private.member_role(v_event) is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return not exists (
    select 1
    from public.participants p
    join public.event_stations s on s.event_id = p.event_id and s.required
    left join public.examinations e on e.participant_id = p.id and e.station_id = s.id
    where p.id = p_participant_id
      and (e.id is null or e.verified_at is null or e.status not in ('selesai', 'tidak_dilakukan'))
  );
end;
$$;

create or replace function public.record_print(p_event_id uuid, p_participant_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := private.member_role(p_event_id);
  v_status text;
  v_version integer;
  v_id uuid := gen_random_uuid();
  v_event uuid;
begin
  if v_role not in ('admin', 'petugas_cetak') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select event_id into v_event from public.participants where id = p_participant_id;
  if v_event is distinct from p_event_id then
    raise exception 'not_found' using errcode = '42501';
  end if;
  if not public.participant_report_approved(p_participant_id) then
    raise exception 'not_approved' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.report_print_jobs j
    where j.participant_id = p_participant_id and j.status in ('printed', 'reprinted')
  ) then
    v_status := 'reprinted';
  else
    v_status := 'printed';
  end if;
  select coalesce(max(report_version), 0) + 1 into v_version
  from public.report_print_jobs where participant_id = p_participant_id;
  insert into public.report_print_jobs (id, event_id, participant_id, report_version, status, printed_by, printed_at)
  values (v_id, p_event_id, p_participant_id, v_version, v_status, auth.uid(), now());
  return jsonb_build_object('ok', true, 'id', v_id, 'status', v_status, 'report_version', v_version);
end;
$$;

create or replace function public.record_export(p_event_id uuid, p_kind text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := private.member_role(p_event_id);
  v_id uuid := gen_random_uuid();
begin
  if p_kind = 'aggregate' and v_role not in ('admin', 'koordinator', 'verifikator') then
    raise exception 'forbidden' using errcode = '42501';
  elsif p_kind = 'individual' and v_role not in ('admin', 'petugas_cetak') then
    raise exception 'forbidden' using errcode = '42501';
  elsif p_kind not in ('aggregate', 'individual') then
    raise exception 'bad_kind' using errcode = '23514';
  end if;
  insert into public.audit_events (actor_id, event_id, action, object_type, object_id)
  values (auth.uid(), p_event_id, 'export_' || p_kind, 'event', p_event_id);
  return v_id;
end;
$$;

create or replace function public.commit_participant_import(p_event_id uuid, p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
  v_row jsonb;
  v_i integer := 0;
  v_errors jsonb := '[]'::jsonb;
  v_no text;
  v_name text;
  v_class text;
  v_group text;
  v_sex text;
  v_birth text;
  v_class_id uuid;
  v_group_id uuid;
  v_seen text[] := array[]::text[];
  v_line integer;
begin
  if private.member_role(p_event_id) is distinct from 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if (select status from public.events where id = p_event_id) = 'closed' then
    raise exception 'event_closed' using errcode = '42501';
  end if;
  v_count := coalesce(jsonb_array_length(p_rows), 0);
  if v_count = 0 then
    return jsonb_build_object('ok', false, 'errors', jsonb_build_array(jsonb_build_object('line', 1, 'message', 'Tidak ada baris.')));
  end if;
  if v_count > 500 then
    return jsonb_build_object('ok', false, 'errors', jsonb_build_array(jsonb_build_object('line', 1, 'message', 'Maksimal 500 baris.')));
  end if;
  perform 1 from public.events where id = p_event_id for update;

  for v_row in select * from jsonb_array_elements(p_rows)
  loop
    v_i := v_i + 1;
    v_line := coalesce((v_row->>'line')::integer, v_i + 1);
    v_name := btrim(coalesce(v_row->>'full_name', ''));
    v_no := btrim(coalesce(v_row->>'participant_no', ''));
    v_class := btrim(coalesce(v_row->>'class_name', ''));
    v_group := upper(btrim(coalesce(v_row->>'group_code', '')));
    v_sex := upper(btrim(coalesce(v_row->>'sex', 'tidak_dicatat')));
    v_birth := nullif(btrim(coalesce(v_row->>'birth_date', '')), '');
    if char_length(v_name) < 2 then
      v_errors := v_errors || jsonb_build_array(jsonb_build_object('line', v_line, 'message', 'Nama tidak valid.'));
    end if;
    if v_no !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$' then
      v_errors := v_errors || jsonb_build_array(jsonb_build_object('line', v_line, 'message', 'Nomor peserta tidak valid.'));
    elsif v_no = any (v_seen) or exists (
      select 1 from public.participants p where p.event_id = p_event_id and p.participant_no = v_no
    ) then
      v_errors := v_errors || jsonb_build_array(jsonb_build_object('line', v_line, 'message', 'Nomor peserta dobel.'));
    end if;
    v_seen := v_seen || v_no;
    if v_sex not in ('L', 'P', 'TIDAK_DICATAT') then
      v_errors := v_errors || jsonb_build_array(jsonb_build_object('line', v_line, 'message', 'Jenis kelamin tidak valid.'));
    end if;
    if v_birth is not null and (v_birth !~ '^\d{4}-\d{2}-\d{2}$' or v_birth::date < date '1990-01-01' or v_birth::date > current_date) then
      v_errors := v_errors || jsonb_build_array(jsonb_build_object('line', v_line, 'message', 'Tanggal lahir tidak valid.'));
    end if;
    if not exists (select 1 from public.event_classes c where c.event_id = p_event_id and c.name = v_class) then
      v_errors := v_errors || jsonb_build_array(jsonb_build_object('line', v_line, 'message', 'Kelas tidak ada.'));
    end if;
    if not exists (select 1 from public.event_groups g where g.event_id = p_event_id and g.code = v_group) then
      v_errors := v_errors || jsonb_build_array(jsonb_build_object('line', v_line, 'message', 'Kelompok tidak ada.'));
    end if;
  end loop;

  if jsonb_array_length(v_errors) > 0 then
    return jsonb_build_object('ok', false, 'errors', v_errors, 'inserted', 0);
  end if;

  for v_row in select * from jsonb_array_elements(p_rows)
  loop
    v_name := btrim(v_row->>'full_name');
    v_no := btrim(v_row->>'participant_no');
    v_class := btrim(v_row->>'class_name');
    v_group := upper(btrim(v_row->>'group_code'));
    v_sex := lower(btrim(coalesce(v_row->>'sex', 'tidak_dicatat')));
    if v_sex = 'tidak_dicatat' then
      v_sex := 'tidak_dicatat';
    end if;
    v_birth := nullif(btrim(coalesce(v_row->>'birth_date', '')), '');
    select id into v_class_id from public.event_classes where event_id = p_event_id and name = v_class;
    select id into v_group_id from public.event_groups where event_id = p_event_id and code = v_group;
    insert into public.participants (event_id, participant_no, full_name, class_id, group_id, sex, birth_date, qr_token)
    values (
      p_event_id, v_no, v_name, v_class_id, v_group_id,
      case when v_sex in ('l', 'p') then upper(v_sex) else 'tidak_dicatat' end,
      v_birth::date,
      null
    );
  end loop;
  insert into public.audit_events (actor_id, event_id, action, object_type, object_id)
  values (auth.uid(), p_event_id, 'import_participants', 'event', p_event_id);
  return jsonb_build_object('ok', true, 'inserted', v_count, 'errors', '[]'::jsonb);
end;
$$;

revoke all on function public.compute_dental_index(uuid, boolean) from public, anon, authenticated;
revoke all on function public.recompute_dental_meta(uuid) from public, anon, authenticated;
revoke all on function public.is_valid_fdi(integer) from public;
revoke all on function public.is_valid_visus(text) from public;
revoke all on function public.dental_finding_shape_ok(text, text, smallint, text, text, boolean, text, text, text) from public;
revoke all on function public.ent_finding_ok(text, text) from public;
grant execute on function public.is_valid_fdi(integer) to authenticated, service_role;
grant execute on function public.is_valid_visus(text) to authenticated, service_role;
grant execute on function public.dental_finding_shape_ok(text, text, smallint, text, text, boolean, text, text, text) to authenticated, service_role;
grant execute on function public.ent_finding_ok(text, text) to authenticated, service_role;

do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'create_event', 'add_class', 'add_membership', 'revoke_membership', 'ensure_examination',
        'save_general', 'save_dental_finding', 'save_dental_finding_on_teeth', 'update_dental_finding',
        'delete_dental_finding', 'save_tooth_status', 'record_explicit_normal', 'set_protocol_complete',
        'set_oral_hygiene', 'upsert_ent', 'upsert_eye', 'set_exam_workflow', 'verify_examination',
        'dashboard_aggregate', 'incomplete_participants', 'participant_report_approved',
        'record_print', 'record_export', 'commit_participant_import'
      )
  loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $$;
