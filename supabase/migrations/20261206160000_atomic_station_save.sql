-- One transaction for findings, explicit Normal sections, and the derived post status.
-- Free-text anjuran is stored beside the allowed recommendation code so
-- examinations_state_chk still holds.

alter table public.examinations add column if not exists anjuran_text text;

alter table public.ent_results add column if not exists section_choices jsonb;
alter table public.eye_results add column if not exists section_choices jsonb;
alter table public.general_results add column if not exists section_choices jsonb;
alter table public.dental_exam_meta add column if not exists section_choices jsonb;

create or replace function private.recommendation_code(p_text text, p_outcome text)
returns text
language sql
immutable
set search_path = public, pg_catalog
as $$
  select case
    when p_text in ('tidak_perlu_tindak_lanjut', 'kontrol_rutin', 'rujukan', 'segera') then p_text
    when p_outcome = 'normal' then 'tidak_perlu_tindak_lanjut'
    when p_text ilike '%segera%' then 'segera'
    when p_text ilike '%kontrol%' then 'kontrol_rutin'
    else 'rujukan'
  end;
$$;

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
    return jsonb_build_object('ok', true, 'idempotent', true, 'version', (v_lock->>'version')::integer);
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
  return jsonb_build_object('ok', true, 'idempotent', false, 'version', p_expected_version + 1);
exception
  when unique_violation then
    if private.idempotent_hit(p_mutation_id) is not null then
      return jsonb_build_object('ok', true, 'idempotent', true, 'version', private.idempotent_hit(p_mutation_id));
    end if;
    raise;
end;
$$;

revoke all on function public.save_station_visit(uuid, integer, uuid, text, text, boolean, jsonb) from public, anon;
grant execute on function public.save_station_visit(uuid, integer, uuid, text, text, boolean, jsonb) to authenticated, service_role;

revoke all on function private.recommendation_code(text, text) from public, anon, authenticated;
