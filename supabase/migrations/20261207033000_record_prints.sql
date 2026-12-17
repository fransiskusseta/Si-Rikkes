-- One atomic official-print record for every approved student.
-- A repeated call with the same mutation id does not insert again.
-- Each inserted print job is audited by the existing per-row trigger.

create or replace function public.record_prints(
  p_event_id uuid,
  p_participant_ids uuid[],
  p_mutation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := private.member_role(p_event_id);
  v_ids uuid[];
  v_id uuid;
  v_event uuid;
  v_status text;
  v_version integer;
  v_job uuid;
  v_count integer := 0;
  v_prior integer;
begin
  if auth.uid() is null or v_role not in ('admin', 'petugas_cetak') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_mutation_id is not null and exists (
    select 1 from public.audit_events a
    where a.event_id = p_event_id
      and a.actor_id = auth.uid()
      and a.action = 'record_prints'
      and a.object_id = p_mutation_id
  ) then
    select a.version into v_prior
    from public.audit_events a
    where a.event_id = p_event_id
      and a.actor_id = auth.uid()
      and a.action = 'record_prints'
      and a.object_id = p_mutation_id
    limit 1;
    return jsonb_build_object('ok', true, 'idempotent', true, 'count', coalesce(v_prior, 0));
  end if;

  select coalesce(array_agg(distinct item), '{}'::uuid[]) into v_ids
  from unnest(coalesce(p_participant_ids, '{}')) as item
  where item is not null;

  perform 1 from public.events where id = p_event_id for update;

  foreach v_id in array v_ids loop
    select event_id into v_event from public.participants where id = v_id;
    if v_event is distinct from p_event_id then
      raise exception 'not_found' using errcode = '42501';
    end if;
    if not public.participant_report_approved(v_id) then
      raise exception 'not_approved' using errcode = '42501';
    end if;
  end loop;

  foreach v_id in array v_ids loop
    if exists (
      select 1 from public.report_print_jobs j
      where j.participant_id = v_id and j.status in ('printed', 'reprinted')
    ) then
      v_status := 'reprinted';
    else
      v_status := 'printed';
    end if;
    select coalesce(max(report_version), 0) + 1 into v_version
    from public.report_print_jobs where participant_id = v_id;
    v_job := gen_random_uuid();
    insert into public.report_print_jobs (id, event_id, participant_id, report_version, status, printed_by, printed_at)
    values (v_job, p_event_id, v_id, v_version, v_status, auth.uid(), now());
    v_count := v_count + 1;
  end loop;

  if p_mutation_id is not null then
    insert into public.audit_events (actor_id, event_id, action, object_type, object_id, version)
    values (auth.uid(), p_event_id, 'record_prints', 'print_batch', p_mutation_id, v_count);
  end if;
  return jsonb_build_object('ok', true, 'idempotent', false, 'count', v_count);
end;
$$;

revoke all on function public.record_prints(uuid, uuid[], uuid) from public, anon;
grant execute on function public.record_prints(uuid, uuid[], uuid) to authenticated, service_role;
