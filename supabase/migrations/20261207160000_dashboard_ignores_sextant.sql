-- Sextant rows stay in dental_findings. Progres and Rekap no longer count them.
-- Completion and signing do not read this column; no constraint is dropped.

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
      and f.location_type is distinct from 'sextant'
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
            and f.location_type is distinct from 'sextant'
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
      'dental_index', private.dental_index_summary(p_event_id, false)
    )
  );
end;
$$;
