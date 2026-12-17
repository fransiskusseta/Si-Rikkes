-- Return Umum section choices with the station payload so Normal / Ada kelainan survives reload.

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
        'complaint', g.complaint, 'physical_findings', g.physical_findings, 'other_findings', g.other_findings, 'section_choices', g.section_choices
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

