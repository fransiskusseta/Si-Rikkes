-- A caries, root remnant, or filling counts in d/D or f/F even when the
-- tooth status is unerupted, exfoliated, or missing for another reason.
-- Event means stay separate: dmft is primary teeth only, DMFT is permanent
-- teeth only, each divided by students who have that dentition and a complete index.

create or replace function public.compute_dental_index(p_exam uuid, p_protocol boolean)
returns table (
  index_status text,
  dmft_d smallint,
  dmft_m smallint,
  dmft_f smallint,
  dmft_total smallint,
  perm_d smallint,
  perm_m smallint,
  perm_f smallint,
  perm_total smallint,
  index_note text
)
language plpgsql
stable
set search_path = public
as $$
declare
  v_status text;
  v_d integer := 0;
  v_m integer := 0;
  v_f integer := 0;
  v_pd integer := 0;
  v_pm integer := 0;
  v_pf integer := 0;
  rec record;
  v_primary boolean;
  v_decayed boolean;
  v_filled boolean;
  v_count integer := 0;
begin
  select e.status into v_status from public.examinations e where e.id = p_exam;
  for rec in
    select u.fdi, u.presence
    from (
      select t.fdi, t.presence
      from public.dental_tooth_status t
      where t.examination_id = p_exam
      union all
      select f.fdi, null::text
      from public.dental_findings f
      where f.examination_id = p_exam
        and f.fdi is not null
        and not exists (
          select 1 from public.dental_tooth_status t
          where t.examination_id = p_exam and t.fdi = f.fdi
        )
    ) u
  loop
    v_count := v_count + 1;
    v_primary := rec.fdi >= 51;
    select exists (
      select 1 from public.dental_findings f
      where f.examination_id = p_exam and f.fdi = rec.fdi
        and (
          f.finding_code in ('karies', 'karies_berulang', 'sisa_akar')
          or (f.finding_code = 'tambalan' and f.filling_has_caries)
        )
    ) into v_decayed;
    select exists (
      select 1 from public.dental_findings f
      where f.examination_id = p_exam and f.fdi = rec.fdi
        and f.finding_code = 'tambalan' and f.filling_has_caries = false
    ) into v_filled;
    if v_decayed then
      if v_primary then v_d := v_d + 1; else v_pd := v_pd + 1; end if;
    elsif v_filled then
      if v_primary then v_f := v_f + 1; else v_pf := v_pf + 1; end if;
    elsif rec.presence = 'hilang_karies' then
      if v_primary then v_m := v_m + 1; else v_pm := v_pm + 1; end if;
    end if;
  end loop;

  if v_status is distinct from 'selesai' or p_protocol is distinct from true or v_count = 0 then
    index_status := case when v_count = 0 then 'tidak_tersedia' else 'parsial' end;
    index_note := case
      when index_status = 'tidak_tersedia' then 'Belum ada pencatatan gigi.'
      else 'Indeks dmft/DMFT tidak dihitung dari odontogram yang belum lengkap.'
    end;
    return next;
    return;
  end if;

  index_status := 'lengkap';
  dmft_d := v_d;
  dmft_m := v_m;
  dmft_f := v_f;
  dmft_total := v_d + v_m + v_f;
  perm_d := v_pd;
  perm_m := v_pm;
  perm_f := v_pf;
  perm_total := v_pd + v_pm + v_pf;
  index_note := 'Sisa akar dihitung sebagai karies (d/D). Temuan pada gigi tetap masuk DMFT, temuan pada gigi susu masuk dmft.';
  return next;
end;
$$;

create or replace function private.dental_index_summary(p_event_id uuid, p_verified_only boolean)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with exams as (
    select m.dmft_total, m.perm_total, m.index_status,
      exists (
        select 1 from public.dental_tooth_status t
        where t.examination_id = e.id and t.fdi >= 51
        union all
        select 1 from public.dental_findings f
        where f.examination_id = e.id and f.fdi >= 51
      ) as has_primary,
      exists (
        select 1 from public.dental_tooth_status t
        where t.examination_id = e.id and t.fdi < 51
        union all
        select 1 from public.dental_findings f
        where f.examination_id = e.id and f.fdi < 51
      ) as has_permanent
    from public.dental_exam_meta m
    join public.examinations e on e.id = m.examination_id
    where e.event_id = p_event_id
      and (not p_verified_only or e.verified_at is not null)
  )
  select jsonb_build_object(
    'lengkap', (select count(*)::int from exams where index_status = 'lengkap'),
    'parsial', (select count(*)::int from exams where index_status = 'parsial'),
    'mean_dmft', (
      select round(avg(dmft_total)::numeric, 2)
      from exams
      where index_status = 'lengkap' and has_primary
    ),
    'n_dmft', (select count(*)::int from exams where index_status = 'lengkap' and has_primary),
    'mean_dmft_permanent', (
      select round(avg(perm_total)::numeric, 2)
      from exams
      where index_status = 'lengkap' and has_permanent
    ),
    'n_dmft_permanent', (select count(*)::int from exams where index_status = 'lengkap' and has_permanent)
  );
$$;

revoke all on function private.dental_index_summary(uuid, boolean) from public, anon, authenticated;

create or replace function private.verified_dental_index(p_event_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select private.dental_index_summary(p_event_id, true);
$$;

-- Recompute stored components with the finding-first rule, then point the
-- event aggregate at the separated means.
update public.dental_exam_meta set index_note = index_note;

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
      'dental_index', private.dental_index_summary(p_event_id, false)
    )
  );
end;
$$;
