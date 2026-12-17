-- open_station_exam and event_bootstrap must not return clinical rows
-- the caller's table policies would hide, and must not create exams for a read role.

create or replace function private.verified_clinical_findings(p_event_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'station', x.station, 'code', x.code, 'numerator', x.numerator, 'denominator', x.denominator
  )), '[]'::jsonb)
  from (
    select 'gigi'::text as station, f.finding_code as code,
      count(distinct e.participant_id)::int as numerator,
      (select count(distinct e2.participant_id)::int
        from public.examinations e2
        join public.event_stations s2 on s2.id = e2.station_id
        where e2.event_id = p_event_id and s2.code = 'gigi' and e2.status = 'selesai' and e2.verified_at is not null) as denominator
    from public.dental_findings f
    join public.examinations e on e.id = f.examination_id
    where e.event_id = p_event_id and e.status = 'selesai' and e.verified_at is not null
    group by f.finding_code
    union all
    select 'tht', f.code, count(distinct e.participant_id)::int,
      (select count(distinct e2.participant_id)::int
        from public.examinations e2
        join public.event_stations s2 on s2.id = e2.station_id
        where e2.event_id = p_event_id and s2.code = 'tht' and e2.status = 'selesai' and e2.verified_at is not null)
    from public.ent_findings f
    join public.examinations e on e.id = f.examination_id
    where e.event_id = p_event_id and e.status = 'selesai' and e.verified_at is not null
    group by f.code
    union all
    select 'mata', f.code, count(distinct e.participant_id)::int,
      (select count(distinct e2.participant_id)::int
        from public.examinations e2
        join public.event_stations s2 on s2.id = e2.station_id
        where e2.event_id = p_event_id and s2.code = 'mata' and e2.status = 'selesai' and e2.verified_at is not null)
    from public.eye_findings f
    join public.examinations e on e.id = f.examination_id
    where e.event_id = p_event_id and e.status = 'selesai' and e.verified_at is not null
    group by f.code
  ) x;
$$;

create or replace function private.verified_dental_index(p_event_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'lengkap', (select count(*)::int from public.dental_exam_meta m join public.examinations e on e.id = m.examination_id where e.event_id = p_event_id and e.verified_at is not null and m.index_status = 'lengkap'),
    'parsial', (select count(*)::int from public.dental_exam_meta m join public.examinations e on e.id = m.examination_id where e.event_id = p_event_id and e.verified_at is not null and m.index_status = 'parsial'),
    'mean_dmft', (select round(avg(m.dmft_total)::numeric, 2) from public.dental_exam_meta m join public.examinations e on e.id = m.examination_id where e.event_id = p_event_id and e.verified_at is not null and m.index_status = 'lengkap'),
    'mean_dmft_permanent', (select round(avg(m.perm_total)::numeric, 2) from public.dental_exam_meta m join public.examinations e on e.id = m.examination_id where e.event_id = p_event_id and e.verified_at is not null and m.index_status = 'lengkap')
  );
$$;

revoke all on function private.verified_clinical_findings(uuid) from public, anon, authenticated;
revoke all on function private.verified_dental_index(uuid) from public, anon, authenticated;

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
  v_dash jsonb;
  v_station_row jsonb;
  v_empty_index jsonb := jsonb_build_object('lengkap', 0, 'parsial', 0, 'mean_dmft', null, 'mean_dmft_permanent', null);
begin
  if auth.uid() is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  if v_role is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select s.code into v_station_code from public.event_stations s where s.id = v_station;
  v_dash := public.dashboard_aggregate(p_event_id);

  if v_role in ('registrasi', 'koordinator') then
    v_dash := v_dash || jsonb_build_object('findings', '[]'::jsonb, 'dental_index', v_empty_index);
  elsif v_role = 'petugas_cetak' then
    v_dash := v_dash || jsonb_build_object(
      'findings', private.verified_clinical_findings(p_event_id),
      'dental_index', private.verified_dental_index(p_event_id)
    );
  elsif v_role = 'petugas' then
    v_dash := jsonb_set(v_dash, '{findings}', coalesce((
      select jsonb_agg(item) from jsonb_array_elements(v_dash->'findings') item
      where item->>'station' = v_station_code
    ), '[]'::jsonb));
    v_dash := jsonb_set(v_dash, '{by_station}', coalesce((
      select jsonb_agg(item) from jsonb_array_elements(v_dash->'by_station') item
      where item->>'code' = v_station_code
    ), '[]'::jsonb));
    select item into v_station_row from jsonb_array_elements(v_dash->'by_station') item limit 1;
    v_dash := v_dash || jsonb_build_object(
      'complete_all', coalesce((v_station_row->>'selesai')::int, 0) + coalesce((v_station_row->>'tidak_dilakukan')::int, 0),
      'incomplete', coalesce((v_station_row->>'belum')::int, 0) + coalesce((v_station_row->>'dalam_proses')::int, 0),
      'ready_to_print', (
        select count(*)::int from public.examinations e
        where e.event_id = p_event_id and e.station_id = v_station and e.verified_at is not null
      ),
      'by_class', coalesce((
        select jsonb_agg(jsonb_build_object(
          'name', c.name, 'sort', c.sort_order, 'registered', c.registered, 'complete', c.complete
        ) order by c.sort_order)
        from (
          select cl.name, cl.sort_order,
            count(p.id)::int as registered,
            count(p.id) filter (where exists (
              select 1 from public.examinations e
              where e.participant_id = p.id and e.station_id = v_station
                and e.status in ('selesai', 'tidak_dilakukan')
            ))::int as complete
          from public.event_classes cl
          left join public.participants p on p.class_id = cl.id
          where cl.event_id = p_event_id
          group by cl.name, cl.sort_order
        ) c
      ), '[]'::jsonb),
      'by_group', coalesce((
        select jsonb_agg(jsonb_build_object(
          'code', g.code, 'registered', g.registered, 'complete', g.complete
        ) order by g.sort_order)
        from (
          select gr.code, gr.sort_order,
            count(p.id)::int as registered,
            count(p.id) filter (where exists (
              select 1 from public.examinations e
              where e.participant_id = p.id and e.station_id = v_station
                and e.status in ('selesai', 'tidak_dilakukan')
            ))::int as complete
          from public.event_groups gr
          left join public.participants p on p.group_id = gr.id
          where gr.event_id = p_event_id
          group by gr.code, gr.sort_order
        ) g
      ), '[]'::jsonb)
    );
    if v_station_code is distinct from 'gigi' then
      v_dash := v_dash || jsonb_build_object('dental_index', v_empty_index);
    end if;
  end if;

  return jsonb_build_object(
    'event', (
      select jsonb_build_object('name', e.name, 'event_date', e.event_date, 'location', e.location, 'status', e.status)
      from public.events e where e.id = p_event_id
    ),
    'membership', jsonb_build_object('role', v_role, 'station_code', v_station_code),
    'roster', case
      when v_role in ('admin', 'registrasi', 'petugas', 'verifikator', 'petugas_cetak') then coalesce((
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
      ), '[]'::jsonb)
      else '[]'::jsonb
    end,
    'dashboard', v_dash,
    'incomplete', case
      when v_role in ('admin', 'registrasi', 'verifikator', 'petugas', 'petugas_cetak') then coalesce((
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
  v_verified timestamptz;
  v_closed boolean;
  v_payload jsonb;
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
     or v_role in ('registrasi', 'koordinator')
     or v_role not in ('admin', 'verifikator', 'petugas', 'petugas_cetak')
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
  select e.id, e.verified_at into v_exam, v_verified
  from public.examinations e
  where e.participant_id = p_participant_id and e.station_id = v_station;
  if v_exam is not null and (v_role <> 'petugas_cetak' or v_verified is not null) then
    v_payload := private.station_exam_payload(v_exam);
  else
    v_payload := null;
  end if;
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
    'exam', v_payload
  );
end;
$$;
