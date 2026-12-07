-- event_print_bundle must return only what table RLS would return.
-- examinations_select lets petugas_cetak read every exam row (status and metadata).
-- Clinical tables let petugas_cetak read a row only when examinations.verified_at is set.
-- admin and verifikator still receive every clinical row. Station petugas stays refused.

drop function if exists public.event_print_bundle(uuid);

create or replace function public.event_print_bundle(p_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role text := private.member_role(p_event_id);
begin
  if auth.uid() is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  if v_role not in ('admin', 'verifikator', 'petugas_cetak') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'event', (
      select jsonb_build_object(
        'name', e.name,
        'event_date', e.event_date,
        'location', e.location,
        'institution_name', e.institution_name,
        'school_name', e.school_name
      )
      from public.events e where e.id = p_event_id
    ),
    'students', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id,
        'participant_no', p.participant_no,
        'full_name', p.full_name,
        'sex', p.sex,
        'class_name', c.name,
        'class_sort', c.sort_order,
        'group_code', g.code,
        'exams', coalesce((
          select jsonb_agg(jsonb_build_object(
            'code', s.code,
            'status', ex.status,
            'outcome', ex.outcome,
            'normal_explicit', ex.normal_explicit,
            'verified_at', ex.verified_at,
            'recommendation', ex.recommendation,
            'anjuran_text', ex.anjuran_text,
            'not_done_reason', ex.not_done_reason,
            'general', case when v_role = 'petugas_cetak' and ex.verified_at is null then null else (
              select jsonb_build_object(
                'weight_kg', gr.weight_kg, 'height_cm', gr.height_cm, 'bmi', gr.bmi, 'bmi_z', gr.bmi_z,
                'nutrition_label', gr.nutrition_label, 'nutrition_reason', gr.nutrition_reason,
                'complaint', gr.complaint, 'physical_findings', gr.physical_findings, 'other_findings', gr.other_findings
              ) from public.general_results gr where gr.examination_id = ex.id
            ) end,
            'teeth', case when v_role = 'petugas_cetak' and ex.verified_at is null then '[]'::jsonb else coalesce((
              select jsonb_agg(jsonb_build_object('fdi', t.fdi, 'presence', t.presence))
              from public.dental_tooth_status t where t.examination_id = ex.id
            ), '[]'::jsonb) end,
            'dental_findings', case when v_role = 'petugas_cetak' and ex.verified_at is null then '[]'::jsonb else coalesce((
              select jsonb_agg(jsonb_build_object(
                'finding_code', f.finding_code, 'location_type', f.location_type, 'fdi', f.fdi,
                'sextant', f.sextant, 'anatomical_site', f.anatomical_site, 'filling_has_caries', f.filling_has_caries,
                'hygiene', f.hygiene, 'malocclusion', f.malocclusion, 'lesion', f.lesion, 'detail', f.detail
              )) from public.dental_findings f where f.examination_id = ex.id
            ), '[]'::jsonb) end,
            'meta', case when v_role = 'petugas_cetak' and ex.verified_at is null then null else (
              select jsonb_build_object(
                'index_status', m.index_status, 'index_note', m.index_note,
                'dmft_d', m.dmft_d, 'dmft_m', m.dmft_m, 'dmft_f', m.dmft_f, 'dmft_total', m.dmft_total,
                'perm_d', m.perm_d, 'perm_m', m.perm_m, 'perm_f', m.perm_f, 'perm_total', m.perm_total
              ) from public.dental_exam_meta m where m.examination_id = ex.id
            ) end,
            'ent', case when v_role = 'petugas_cetak' and ex.verified_at is null then null else (
              select jsonb_build_object(
                'hearing_performed', r.hearing_performed, 'hearing_method', r.hearing_method,
                'hearing_right', r.hearing_right, 'hearing_left', r.hearing_left,
                'hearing_impression', r.hearing_impression, 'notes', r.notes
              ) from public.ent_results r where r.examination_id = ex.id
            ) end,
            'ent_findings', case when v_role = 'petugas_cetak' and ex.verified_at is null then '[]'::jsonb else coalesce((
              select jsonb_agg(jsonb_build_object('code', f.code, 'side', f.side, 'detail', f.detail))
              from public.ent_findings f where f.examination_id = ex.id
            ), '[]'::jsonb) end,
            'eye', case when v_role = 'petugas_cetak' and ex.verified_at is null then null else (
              select jsonb_build_object(
                'method', r.method, 'distance_m', r.distance_m, 'correction', r.correction,
                'visus_od', r.visus_od, 'visus_os', r.visus_os,
                'refraction_performed', r.refraction_performed, 'refraction_od', r.refraction_od, 'refraction_os', r.refraction_os,
                'notes', r.notes
              ) from public.eye_results r where r.examination_id = ex.id
            ) end,
            'eye_findings', case when v_role = 'petugas_cetak' and ex.verified_at is null then '[]'::jsonb else coalesce((
              select jsonb_agg(jsonb_build_object('code', f.code, 'side', f.side, 'detail', f.detail))
              from public.eye_findings f where f.examination_id = ex.id
            ), '[]'::jsonb) end
          ))
          from public.examinations ex
          join public.event_stations s on s.id = ex.station_id
          where ex.participant_id = p.id and ex.event_id = p_event_id
        ), '[]'::jsonb)
      ) order by c.sort_order, p.participant_no)
      from public.participants p
      join public.event_classes c on c.id = p.class_id
      join public.event_groups g on g.id = p.group_id
      where p.event_id = p_event_id
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.event_print_bundle(uuid) from public, anon;
grant execute on function public.event_print_bundle(uuid) to authenticated, service_role;
