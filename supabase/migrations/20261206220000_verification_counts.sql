-- Signed counts and the verifier queue stay inside event_bootstrap.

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
  v_dash := jsonb_set(v_dash, '{by_station}', coalesce((
    select jsonb_agg(
      item || jsonb_build_object('disahkan', (
        select count(*)::int from public.examinations e
        join public.event_stations st on st.id = e.station_id
        where e.event_id = p_event_id and st.code = item->>'code'
          and e.verified_at is not null
          and e.status in ('selesai', 'tidak_dilakukan')
      ))
      order by ord
    )
    from jsonb_array_elements(v_dash->'by_station') with ordinality as station_row(item, ord)
  ), '[]'::jsonb));
  v_dash := v_dash || jsonb_build_object('verified_all', coalesce((v_dash->>'ready_to_print')::int, 0));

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
      'verified_all', (
        select count(*)::int from public.examinations e
        where e.event_id = p_event_id and e.station_id = v_station and e.verified_at is not null
          and e.status in ('selesai', 'tidak_dilakukan')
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
    end,
    'awaiting_verification', case
      when v_role in ('admin', 'verifikator') then coalesce((
        select jsonb_agg(jsonb_build_object(
          'participant_id', p.id,
          'participant_no', p.participant_no,
          'full_name', p.full_name,
          'class_name', c.name,
          'station', s.code
        ) order by c.sort_order, p.participant_no, s.sort_order)
        from public.examinations e
        join public.participants p on p.id = e.participant_id
        join public.event_classes c on c.id = p.class_id
        join public.event_stations s on s.id = e.station_id
        where e.event_id = p_event_id
          and e.status in ('selesai', 'tidak_dilakukan')
          and e.verified_at is null
      ), '[]'::jsonb)
      else '[]'::jsonb
    end
  );
end;
$$;

