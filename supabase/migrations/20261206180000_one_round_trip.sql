-- One round trip for the event screen and one for a station form.
-- Also cache membership checks as InitPlans and index the composite foreign keys.

create index if not exists examinations_participant_event_idx on public.examinations (participant_id, event_id);
create index if not exists examinations_station_event_idx on public.examinations (station_id, event_id);
create index if not exists participants_class_event_idx on public.participants (class_id, event_id);
create index if not exists event_memberships_station_event_idx on public.event_memberships (station_id, event_id);

create or replace function private.member_role(p_event uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select m.role
  from public.event_memberships m
  where m.event_id = p_event
    and m.user_id = (select auth.uid())
    and m.status = 'active'
  limit 1;
$$;

create or replace function private.member_station(p_event uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select m.station_id
  from public.event_memberships m
  where m.event_id = p_event
    and m.user_id = (select auth.uid())
    and m.status = 'active'
  limit 1;
$$;

drop policy if exists events_select on public.events;
drop policy if exists events_update on public.events;
drop policy if exists stations_select on public.event_stations;
drop policy if exists stations_write on public.event_stations;
drop policy if exists stations_update on public.event_stations;
drop policy if exists classes_select on public.event_classes;
drop policy if exists classes_write on public.event_classes;
drop policy if exists classes_update on public.event_classes;
drop policy if exists groups_select on public.event_groups;
drop policy if exists groups_write on public.event_groups;
drop policy if exists groups_update on public.event_groups;
drop policy if exists memberships_select on public.event_memberships;
drop policy if exists participants_select on public.participants;
drop policy if exists participants_insert on public.participants;
drop policy if exists participants_update on public.participants;
drop policy if exists examinations_select on public.examinations;
drop policy if exists clinical_select on public.general_results;
drop policy if exists dental_tooth_select on public.dental_tooth_status;
drop policy if exists dental_finding_select on public.dental_findings;
drop policy if exists dental_meta_select on public.dental_exam_meta;
drop policy if exists ent_select on public.ent_results;
drop policy if exists ent_finding_select on public.ent_findings;
drop policy if exists eye_select on public.eye_results;
drop policy if exists eye_finding_select on public.eye_findings;
drop policy if exists audit_select on public.audit_events;
drop policy if exists print_select on public.report_print_jobs;

create policy events_select on public.events
for select to authenticated
using ((select private.member_role(id)) is not null);

create policy events_update on public.events
for update to authenticated
using ((select private.member_role(id)) = 'admin')
with check ((select private.member_role(id)) = 'admin');

create policy stations_select on public.event_stations
for select to authenticated
using ((select private.member_role(event_id)) is not null);

create policy stations_write on public.event_stations
for insert to authenticated
with check ((select private.member_role(event_id)) = 'admin');

create policy stations_update on public.event_stations
for update to authenticated
using ((select private.member_role(event_id)) = 'admin')
with check ((select private.member_role(event_id)) = 'admin');

create policy classes_select on public.event_classes
for select to authenticated
using ((select private.member_role(event_id)) is not null);

create policy classes_write on public.event_classes
for insert to authenticated
with check ((select private.member_role(event_id)) = 'admin');

create policy classes_update on public.event_classes
for update to authenticated
using ((select private.member_role(event_id)) = 'admin')
with check ((select private.member_role(event_id)) = 'admin');

create policy groups_select on public.event_groups
for select to authenticated
using ((select private.member_role(event_id)) is not null);

create policy groups_write on public.event_groups
for insert to authenticated
with check ((select private.member_role(event_id)) = 'admin');

create policy groups_update on public.event_groups
for update to authenticated
using ((select private.member_role(event_id)) = 'admin')
with check ((select private.member_role(event_id)) = 'admin');

create policy memberships_select on public.event_memberships
for select to authenticated
using (
  user_id = (select auth.uid())
  or (select private.member_role(event_id)) = 'admin'
);

create policy participants_select on public.participants
for select to authenticated
using ((select private.member_role(event_id)) in ('admin', 'registrasi', 'petugas', 'verifikator', 'petugas_cetak'));

create policy participants_insert on public.participants
for insert to authenticated
with check ((select private.member_role(event_id)) in ('admin', 'registrasi'));

create policy participants_update on public.participants
for update to authenticated
using ((select private.member_role(event_id)) in ('admin', 'registrasi'))
with check ((select private.member_role(event_id)) in ('admin', 'registrasi'));

create policy examinations_select on public.examinations
for select to authenticated
using (
  (select private.member_role(event_id)) in ('admin', 'verifikator', 'registrasi', 'petugas_cetak')
  or (
    (select private.member_role(event_id)) = 'petugas'
    and station_id = (select private.member_station(event_id))
  )
);

create policy clinical_select on public.general_results
for select to authenticated
using (
  exists (
    select 1 from public.examinations e
    where e.id = general_results.examination_id
      and (
        (select private.member_role(e.event_id)) in ('admin', 'verifikator')
        or (
          (select private.member_role(e.event_id)) = 'petugas'
          and e.station_id = (select private.member_station(e.event_id))
        )
        or (
          (select private.member_role(e.event_id)) = 'petugas_cetak'
          and e.verified_at is not null
        )
      )
  )
);

create policy dental_tooth_select on public.dental_tooth_status
for select to authenticated
using (
  exists (
    select 1 from public.examinations e
    where e.id = dental_tooth_status.examination_id
      and (
        (select private.member_role(e.event_id)) in ('admin', 'verifikator')
        or ((select private.member_role(e.event_id)) = 'petugas' and e.station_id = (select private.member_station(e.event_id)))
        or ((select private.member_role(e.event_id)) = 'petugas_cetak' and e.verified_at is not null)
      )
  )
);

create policy dental_finding_select on public.dental_findings
for select to authenticated
using (
  exists (
    select 1 from public.examinations e
    where e.id = dental_findings.examination_id
      and (
        (select private.member_role(e.event_id)) in ('admin', 'verifikator')
        or ((select private.member_role(e.event_id)) = 'petugas' and e.station_id = (select private.member_station(e.event_id)))
        or ((select private.member_role(e.event_id)) = 'petugas_cetak' and e.verified_at is not null)
      )
  )
);

create policy dental_meta_select on public.dental_exam_meta
for select to authenticated
using (
  exists (
    select 1 from public.examinations e
    where e.id = dental_exam_meta.examination_id
      and (
        (select private.member_role(e.event_id)) in ('admin', 'verifikator')
        or ((select private.member_role(e.event_id)) = 'petugas' and e.station_id = (select private.member_station(e.event_id)))
        or ((select private.member_role(e.event_id)) = 'petugas_cetak' and e.verified_at is not null)
      )
  )
);

create policy ent_select on public.ent_results
for select to authenticated
using (
  exists (
    select 1 from public.examinations e
    where e.id = ent_results.examination_id
      and (
        (select private.member_role(e.event_id)) in ('admin', 'verifikator')
        or ((select private.member_role(e.event_id)) = 'petugas' and e.station_id = (select private.member_station(e.event_id)))
        or ((select private.member_role(e.event_id)) = 'petugas_cetak' and e.verified_at is not null)
      )
  )
);

create policy ent_finding_select on public.ent_findings
for select to authenticated
using (
  exists (
    select 1 from public.examinations e
    where e.id = ent_findings.examination_id
      and (
        (select private.member_role(e.event_id)) in ('admin', 'verifikator')
        or ((select private.member_role(e.event_id)) = 'petugas' and e.station_id = (select private.member_station(e.event_id)))
        or ((select private.member_role(e.event_id)) = 'petugas_cetak' and e.verified_at is not null)
      )
  )
);

create policy eye_select on public.eye_results
for select to authenticated
using (
  exists (
    select 1 from public.examinations e
    where e.id = eye_results.examination_id
      and (
        (select private.member_role(e.event_id)) in ('admin', 'verifikator')
        or ((select private.member_role(e.event_id)) = 'petugas' and e.station_id = (select private.member_station(e.event_id)))
        or ((select private.member_role(e.event_id)) = 'petugas_cetak' and e.verified_at is not null)
      )
  )
);

create policy eye_finding_select on public.eye_findings
for select to authenticated
using (
  exists (
    select 1 from public.examinations e
    where e.id = eye_findings.examination_id
      and (
        (select private.member_role(e.event_id)) in ('admin', 'verifikator')
        or ((select private.member_role(e.event_id)) = 'petugas' and e.station_id = (select private.member_station(e.event_id)))
        or ((select private.member_role(e.event_id)) = 'petugas_cetak' and e.verified_at is not null)
      )
  )
);

create policy audit_select on public.audit_events
for select to authenticated
using (event_id is not null and (select private.member_role(event_id)) = 'admin');

create policy print_select on public.report_print_jobs
for select to authenticated
using ((select private.member_role(event_id)) in ('admin', 'petugas_cetak', 'verifikator'));

create or replace function private.station_exam_payload(p_examination_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_code text;
  v_base jsonb;
begin
  select s.code, jsonb_build_object(
    'id', e.id,
    'version', e.version,
    'status', e.status,
    'outcome', e.outcome,
    'recommendation', e.recommendation,
    'anjuran_text', e.anjuran_text,
    'normal_explicit', e.normal_explicit,
    'verified_at', e.verified_at,
    'not_done_reason', e.not_done_reason
  )
  into v_code, v_base
  from public.examinations e
  join public.event_stations s on s.id = e.station_id
  where e.id = p_examination_id;
  if v_base is null then
    return null;
  end if;
  if v_code = 'umum' then
    return v_base || jsonb_build_object(
      'general', (select jsonb_build_object(
        'weight_kg', g.weight_kg, 'height_cm', g.height_cm, 'bmi', g.bmi, 'bmi_z', g.bmi_z,
        'nutrition_label', g.nutrition_label, 'nutrition_reason', g.nutrition_reason,
        'complaint', g.complaint, 'physical_findings', g.physical_findings, 'other_findings', g.other_findings
      ) from public.general_results g where g.examination_id = p_examination_id),
      'teeth', '[]'::jsonb, 'dental_findings', '[]'::jsonb, 'meta', null,
      'ent', null, 'ent_findings', '[]'::jsonb, 'eye', null, 'eye_findings', '[]'::jsonb
    );
  elsif v_code = 'gigi' then
    return v_base || jsonb_build_object(
      'general', null,
      'teeth', coalesce((select jsonb_agg(jsonb_build_object('fdi', t.fdi, 'presence', t.presence)) from public.dental_tooth_status t where t.examination_id = p_examination_id), '[]'::jsonb),
      'dental_findings', coalesce((select jsonb_agg(jsonb_build_object(
        'id', f.id, 'finding_code', f.finding_code, 'location_type', f.location_type, 'fdi', f.fdi,
        'sextant', f.sextant, 'anatomical_site', f.anatomical_site, 'filling_has_caries', f.filling_has_caries,
        'hygiene', f.hygiene, 'malocclusion', f.malocclusion, 'lesion', f.lesion, 'detail', f.detail
      )) from public.dental_findings f where f.examination_id = p_examination_id), '[]'::jsonb),
      'meta', (select jsonb_build_object(
        'explicit_normal_recorded', m.explicit_normal_recorded, 'protocol_complete', m.protocol_complete,
        'index_status', m.index_status, 'dmft_total', m.dmft_total, 'perm_total', m.perm_total,
        'index_note', m.index_note, 'section_choices', m.section_choices
      ) from public.dental_exam_meta m where m.examination_id = p_examination_id),
      'ent', null, 'ent_findings', '[]'::jsonb, 'eye', null, 'eye_findings', '[]'::jsonb
    );
  elsif v_code = 'tht' then
    return v_base || jsonb_build_object(
      'general', null, 'teeth', '[]'::jsonb, 'dental_findings', '[]'::jsonb, 'meta', null,
      'ent', (select jsonb_build_object(
        'hearing_performed', r.hearing_performed, 'hearing_method', r.hearing_method,
        'hearing_right', r.hearing_right, 'hearing_left', r.hearing_left,
        'hearing_impression', r.hearing_impression, 'notes', r.notes, 'section_choices', r.section_choices
      ) from public.ent_results r where r.examination_id = p_examination_id),
      'ent_findings', coalesce((select jsonb_agg(jsonb_build_object(
        'id', f.id, 'code', f.code, 'side', f.side, 'detail', f.detail
      )) from public.ent_findings f where f.examination_id = p_examination_id), '[]'::jsonb),
      'eye', null, 'eye_findings', '[]'::jsonb
    );
  elsif v_code = 'mata' then
    return v_base || jsonb_build_object(
      'general', null, 'teeth', '[]'::jsonb, 'dental_findings', '[]'::jsonb, 'meta', null,
      'ent', null, 'ent_findings', '[]'::jsonb,
      'eye', (select jsonb_build_object(
        'method', r.method, 'distance_m', r.distance_m, 'correction', r.correction,
        'visus_od', r.visus_od, 'visus_os', r.visus_os, 'notes', r.notes, 'section_choices', r.section_choices
      ) from public.eye_results r where r.examination_id = p_examination_id),
      'eye_findings', coalesce((select jsonb_agg(jsonb_build_object(
        'id', f.id, 'code', f.code, 'side', f.side, 'detail', f.detail
      )) from public.eye_findings f where f.examination_id = p_examination_id), '[]'::jsonb)
    );
  end if;
  return v_base;
end;
$$;

revoke all on function private.station_exam_payload(uuid) from public, anon, authenticated;

create or replace function public.event_bootstrap(p_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role text := private.member_role(p_event_id);
  v_station uuid := private.member_station(p_event_id);
  v_station_code text;
begin
  if auth.uid() is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  if v_role is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select s.code into v_station_code from public.event_stations s where s.id = v_station;
  return jsonb_build_object(
    'event', (
      select jsonb_build_object('name', e.name, 'event_date', e.event_date, 'location', e.location, 'status', e.status)
      from public.events e where e.id = p_event_id
    ),
    'membership', jsonb_build_object('role', v_role, 'station_code', v_station_code),
    'roster', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id,
        'participant_no', p.participant_no,
        'full_name', p.full_name,
        'class_name', c.name,
        'sex', p.sex,
        'birth_date', p.birth_date
      ) order by c.sort_order, p.participant_no)
      from public.participants p
      join public.event_classes c on c.id = p.class_id
      where p.event_id = p_event_id
    ), '[]'::jsonb),
    'dashboard', public.dashboard_aggregate(p_event_id),
    'incomplete', case
      when v_role in ('admin', 'registrasi', 'verifikator', 'petugas') then coalesce((
        select jsonb_agg(jsonb_build_object(
          'participant_id', x.participant_id,
          'participant_no', x.participant_no,
          'full_name', x.full_name,
          'class_name', x.class_name,
          'group_code', x.group_code,
          'missing_stations', x.missing_stations
        ))
        from (
          select p.id as participant_id, p.participant_no, p.full_name, c.name as class_name, g.code as group_code,
            array_agg(s.code order by s.sort_order) as missing_stations
          from public.participants p
          join public.event_classes c on c.id = p.class_id
          join public.event_groups g on g.id = p.group_id
          join public.event_stations s on s.event_id = p.event_id and s.required
          left join public.examinations e on e.participant_id = p.id and e.station_id = s.id
          where p.event_id = p_event_id
            and (e.id is null or e.status not in ('selesai', 'tidak_dilakukan'))
            and (v_role <> 'petugas' or s.id = v_station)
          group by p.id, p.participant_no, p.full_name, c.name, c.sort_order, g.code
          order by c.sort_order, p.participant_no
        ) x
      ), '[]'::jsonb)
      else '[]'::jsonb
    end
  );
end;
$$;

revoke all on function public.event_bootstrap(uuid) from public, anon;
grant execute on function public.event_bootstrap(uuid) to authenticated, service_role;

create or replace function public.open_station_exam(p_participant_id uuid, p_station text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event uuid;
  v_station uuid;
  v_role text;
  v_my_station uuid;
  v_exam uuid;
  v_closed boolean;
begin
  if auth.uid() is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  select p.event_id, s.id into v_event, v_station
  from public.participants p
  join public.event_stations s on s.event_id = p.event_id and s.code = p_station
  where p.id = p_participant_id;
  if v_event is null then
    raise exception 'not_found' using errcode = '42501';
  end if;
  v_role := private.member_role(v_event);
  v_my_station := private.member_station(v_event);
  if v_role is null
     or v_role not in ('admin', 'verifikator', 'registrasi', 'petugas_cetak', 'petugas')
     or (v_role = 'petugas' and v_my_station is distinct from v_station) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select e.status = 'closed' into v_closed from public.events e where e.id = v_event;
  if v_role = 'petugas' then
    if v_closed and not exists (
      select 1 from public.examinations e
      where e.participant_id = p_participant_id and e.station_id = v_station
    ) then
      raise exception 'event_closed' using errcode = '42501';
    end if;
    if not v_closed then
      insert into public.examinations (event_id, participant_id, station_id, examiner_user_id)
      values (v_event, p_participant_id, v_station, auth.uid())
      on conflict (participant_id, station_id) do nothing;
    end if;
  end if;
  select e.id into v_exam
  from public.examinations e
  where e.participant_id = p_participant_id and e.station_id = v_station;
  return jsonb_build_object(
    'ok', true,
    'student', (
      select jsonb_build_object(
        'full_name', p.full_name,
        'participant_no', p.participant_no,
        'class_name', c.name,
        'sex', p.sex,
        'birth_date', p.birth_date,
        'event_date', ev.event_date
      )
      from public.participants p
      join public.event_classes c on c.id = p.class_id
      join public.events ev on ev.id = p.event_id
      where p.id = p_participant_id
    ),
    'exam', case when v_exam is null then null else private.station_exam_payload(v_exam) end
  );
end;
$$;

revoke all on function public.open_station_exam(uuid, text) from public, anon;
grant execute on function public.open_station_exam(uuid, text) to authenticated, service_role;

create or replace function public.save_station_visit(
  p_examination_id uuid,
  p_expected_version integer,
  p_mutation_id uuid,
  p_outcome text,
  p_recommendation text,
  p_normal_explicit boolean,
  p_payload jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lock jsonb;
  v_item jsonb;
  v_code text;
  v_fdi integer;
  v_rec text;
  v_anjuran text;
begin
  if p_outcome not in ('normal', 'kelainan') then
    raise exception 'bad_outcome' using errcode = '23514';
  end if;
  v_lock := private.lock_exam(p_examination_id, p_expected_version, p_mutation_id, 'write');
  if (v_lock->>'idempotent')::boolean then
    return jsonb_build_object('ok', true, 'idempotent', true, 'version', (v_lock->>'version')::integer, 'exam', private.station_exam_payload(p_examination_id));
  end if;

  select s.code into v_code
  from public.examinations e
  join public.event_stations s on s.id = e.station_id
  where e.id = p_examination_id;

  if v_code is distinct from p_payload->>'station' then
    raise exception 'station_mismatch' using errcode = '23514';
  end if;

  if v_code = 'tht' then
    insert into public.ent_results (
      examination_id, hearing_performed, hearing_method, hearing_right, hearing_left, hearing_impression, notes, section_choices
    ) values (
      p_examination_id,
      coalesce((p_payload->>'hearing_performed')::boolean, false),
      nullif(p_payload->>'hearing_method', ''),
      nullif(p_payload->>'hearing_right', ''),
      nullif(p_payload->>'hearing_left', ''),
      coalesce(nullif(p_payload->>'hearing_impression', ''), 'tidak_dilakukan'),
      nullif(p_payload->>'notes', ''),
      p_payload->'sections'
    )
    on conflict (examination_id) do update set
      hearing_performed = excluded.hearing_performed,
      hearing_method = excluded.hearing_method,
      hearing_right = excluded.hearing_right,
      hearing_left = excluded.hearing_left,
      hearing_impression = excluded.hearing_impression,
      notes = excluded.notes,
      section_choices = excluded.section_choices;
    delete from public.ent_findings where examination_id = p_examination_id;
    for v_item in select * from jsonb_array_elements(coalesce(p_payload->'findings', '[]'::jsonb))
    loop
      insert into public.ent_findings (examination_id, code, side, detail)
      values (p_examination_id, v_item->>'code', v_item->>'side', nullif(v_item->>'detail', ''));
    end loop;
  elsif v_code = 'umum' then
    insert into public.general_results (examination_id, weight_kg, height_cm, complaint, physical_findings, other_findings, section_choices)
    values (
      p_examination_id,
      nullif(p_payload->>'weight', '')::numeric,
      nullif(p_payload->>'height', '')::numeric,
      nullif(p_payload->>'complaint', ''),
      nullif(p_payload->>'physical', ''),
      nullif(p_payload->>'other', ''),
      p_payload->'sections'
    )
    on conflict (examination_id) do update set
      weight_kg = excluded.weight_kg,
      height_cm = excluded.height_cm,
      complaint = excluded.complaint,
      physical_findings = excluded.physical_findings,
      other_findings = excluded.other_findings,
      section_choices = excluded.section_choices;
  elsif v_code = 'mata' then
    insert into public.eye_results (
      examination_id, method, distance_m, correction, visus_od, visus_os, refraction_performed, notes, section_choices
    ) values (
      p_examination_id,
      nullif(p_payload->>'method', ''),
      nullif(p_payload->>'distance_m', '')::numeric,
      nullif(p_payload->>'correction', ''),
      nullif(p_payload->>'visus_od', ''),
      nullif(p_payload->>'visus_os', ''),
      false,
      nullif(p_payload->>'notes', ''),
      p_payload->'sections'
    )
    on conflict (examination_id) do update set
      method = excluded.method,
      distance_m = excluded.distance_m,
      correction = excluded.correction,
      visus_od = excluded.visus_od,
      visus_os = excluded.visus_os,
      notes = excluded.notes,
      section_choices = excluded.section_choices;
    delete from public.eye_findings where examination_id = p_examination_id;
    for v_item in select * from jsonb_array_elements(coalesce(p_payload->'findings', '[]'::jsonb))
    loop
      insert into public.eye_findings (examination_id, code, side, detail)
      values (p_examination_id, v_item->>'code', v_item->>'side', nullif(v_item->>'detail', ''));
    end loop;
  elsif v_code = 'gigi' then
    if p_outcome = 'normal' and p_payload->'explicit_fdis' is not null then
      if jsonb_array_length(p_payload->'explicit_fdis') = 0 then
        raise exception 'invalid_shape' using errcode = '23514';
      end if;
      for v_fdi in select (jsonb_array_elements_text(p_payload->'explicit_fdis'))::integer
      loop
        if not public.is_valid_fdi(v_fdi) then
          raise exception 'invalid_fdi' using errcode = '23514';
        end if;
        insert into public.dental_tooth_status (examination_id, fdi, presence)
        values (p_examination_id, v_fdi::smallint, 'ada')
        on conflict (examination_id, fdi) do nothing;
      end loop;
      insert into public.dental_exam_meta (examination_id, explicit_normal_recorded, section_choices)
      values (p_examination_id, true, p_payload->'sections')
      on conflict (examination_id) do update set
        explicit_normal_recorded = true,
        section_choices = excluded.section_choices;
    else
      insert into public.dental_exam_meta (examination_id, section_choices)
      values (p_examination_id, p_payload->'sections')
      on conflict (examination_id) do update set section_choices = excluded.section_choices;
    end if;
  else
    raise exception 'bad_station' using errcode = '23514';
  end if;

  if p_outcome = 'normal' then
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
      ) then
        raise exception 'dental_findings_block_normal' using errcode = '23514';
      end if;
    end if;
    if v_code = 'tht' and (
      exists (select 1 from public.ent_findings f where f.examination_id = p_examination_id and f.code in (
        'serumen', 'serumen_sumbatan', 'kelainan_liang', 'kelainan_membran', 'membran_sekret',
        'otitis_eksterna', 'gangguan_pendengaran', 'visualisasi_tidak_memungkinkan',
        'kelainan_hidung', 'rinore', 'deviasi_septum', 'konka_hipertrofi', 'polip', 'faringitis',
        'tonsil_t3', 'tonsil_t4', 'hipertrofi_tonsil'
      ))
      or exists (select 1 from public.ent_results r where r.examination_id = p_examination_id and r.hearing_impression = 'kelainan')
    ) then
      raise exception 'ent_findings_block_normal' using errcode = '23514';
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

  if p_outcome = 'normal' and p_normal_explicit is distinct from true then
    raise exception 'normal_must_be_explicit' using errcode = '23514';
  end if;
  if p_outcome = 'kelainan' and p_normal_explicit is true then
    raise exception 'bad_outcome' using errcode = '23514';
  end if;

  v_rec := private.recommendation_code(p_recommendation, p_outcome);
  if p_recommendation in ('tidak_perlu_tindak_lanjut', 'kontrol_rutin', 'rujukan', 'segera') or nullif(btrim(p_recommendation), '') is null then
    v_anjuran := null;
  else
    v_anjuran := btrim(p_recommendation);
  end if;

  update public.examinations set
    status = 'selesai',
    outcome = p_outcome,
    recommendation = v_rec,
    anjuran_text = v_anjuran,
    not_done_reason = null,
    normal_explicit = p_normal_explicit,
    examiner_user_id = auth.uid(),
    verified_at = null,
    verified_by = null,
    version = version + 1,
    updated_at = now()
  where id = p_examination_id and version = p_expected_version;
  if not found then
    raise exception 'version_conflict' using errcode = '40001';
  end if;
  insert into public.mutation_receipts (id, actor_id, examination_id, result_version)
  values (p_mutation_id, auth.uid(), p_examination_id, p_expected_version + 1);
  if v_code = 'gigi' then
    perform public.recompute_dental_meta(p_examination_id);
  end if;
  return jsonb_build_object('ok', true, 'idempotent', false, 'version', p_expected_version + 1, 'exam', private.station_exam_payload(p_examination_id));
exception
  when unique_violation then
    if private.idempotent_hit(p_mutation_id) is not null then
      return jsonb_build_object('ok', true, 'idempotent', true, 'version', private.idempotent_hit(p_mutation_id), 'exam', private.station_exam_payload(p_examination_id));
    end if;
    raise;
end;
$$;

