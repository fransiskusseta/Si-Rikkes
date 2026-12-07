-- SI-RIKKES schema. Apply with the Supabase SQL editor or CLI as the postgres role.
-- Local tests apply supabase/tests/00_local_auth_stub.sql first.

create schema if not exists extensions;

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pgcrypto') then
    create extension pgcrypto with schema extensions;
  end if;
end $$;

create schema if not exists private;
revoke all on schema private from public;

create or replace function public.is_valid_fdi(p_fdi integer)
returns boolean
language sql
immutable
as $$
  select (p_fdi between 11 and 18)
      or (p_fdi between 21 and 28)
      or (p_fdi between 31 and 38)
      or (p_fdi between 41 and 48)
      or (p_fdi between 51 and 55)
      or (p_fdi between 61 and 65)
      or (p_fdi between 71 and 75)
      or (p_fdi between 81 and 85);
$$;

create or replace function public.is_valid_visus(p_value text)
returns boolean
language sql
immutable
as $$
  select p_value ~ '^(6|5)/(3|4|5|6|7\.5|9|12|18|24|36|48|60|120)$'
      or p_value in ('CF', 'HM', 'LP', 'NLP', '1/60', '2/60', '3/60');
$$;

create or replace function public.dental_finding_shape_ok(
  p_code text,
  p_loc text,
  p_fdi smallint,
  p_sextant text,
  p_site text,
  p_filling boolean,
  p_hygiene text,
  p_maloc text,
  p_lesion text
) returns boolean
language plpgsql
immutable
as $$
declare
  tooth_ok boolean := p_loc = 'gigi' and p_fdi is not null and p_sextant is null and p_site is null and public.is_valid_fdi(p_fdi);
  sext_ok boolean := p_loc = 'sextant' and p_sextant is not null and p_fdi is null and p_site is null;
  ana_ok boolean := p_loc = 'anatomis' and p_site is not null and p_fdi is null and p_sextant is null;
  all_ok boolean := p_loc = 'menyeluruh' and p_fdi is null and p_sextant is null and p_site is null;
  plain boolean := p_filling is null and p_hygiene is null and p_maloc is null and p_lesion is null;
begin
  if p_code in ('karies', 'karies_berulang', 'sisa_akar', 'fraktur', 'goyang_patologis', 'resesi_gingiva') then
    return tooth_ok and plain;
  elsif p_code = 'tambalan' then
    return tooth_ok and p_filling is not null and p_hygiene is null and p_maloc is null and p_lesion is null;
  elsif p_code in ('kalkulus', 'gingivitis') then
    return (tooth_ok or sext_ok) and plain;
  elsif p_code = 'plak' then
    return (tooth_ok or sext_ok or all_ok) and plain;
  elsif p_code = 'abses' then
    return (tooth_ok or ana_ok) and plain;
  elsif p_code = 'maloklusi' then
    return p_maloc is not null and (sext_ok or all_ok) and p_filling is null and p_hygiene is null and p_lesion is null;
  elsif p_code = 'kelainan_mukosa' then
    return ana_ok and p_lesion is not null and p_filling is null and p_hygiene is null and p_maloc is null;
  elsif p_code = 'kebersihan_mulut' then
    return all_ok and p_hygiene is not null and p_filling is null and p_maloc is null and p_lesion is null;
  end if;
  return false;
end;
$$;

create or replace function public.ent_finding_ok(p_code text, p_side text)
returns boolean
language sql
immutable
as $$
  select case
    when p_code in ('serumen', 'serumen_sumbatan', 'kelainan_liang', 'kelainan_membran', 'gangguan_pendengaran', 'visualisasi_tidak_memungkinkan')
      then p_side in ('kanan', 'kiri', 'bilateral')
    when p_code = 'kelainan_hidung' then p_side = 'hidung'
    when p_code = 'hipertrofi_tonsil' then p_side = 'tenggorok'
    when p_code = 'lainnya' then p_side in ('kanan', 'kiri', 'bilateral', 'hidung', 'tenggorok')
    else false
  end;
$$;

create table public.events (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 3 and 160),
  activity_kind text not null check (activity_kind in ('sekolah', 'cfd', 'baksos', 'lainnya')),
  location text not null check (char_length(btrim(location)) between 2 and 160),
  event_date date not null,
  status text not null default 'draft' check (status in ('draft', 'active', 'closed')),
  institution_name text not null check (char_length(institution_name) between 2 and 160),
  school_name text,
  notes text check (notes is null or char_length(notes) <= 2000),
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.event_stations (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  code text not null check (code in ('umum', 'gigi', 'tht', 'mata')),
  name text not null,
  sort_order integer not null check (sort_order > 0),
  required boolean not null default true,
  unique (event_id, code),
  unique (id, event_id)
);

create table public.event_classes (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  sort_order integer not null,
  unique (event_id, name),
  unique (id, event_id)
);

create table public.event_groups (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  code text not null check (code ~ '^[A-Z0-9]{1,8}$'),
  label text not null,
  sort_order integer not null,
  unique (event_id, code),
  unique (id, event_id)
);

create table public.staff_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (char_length(btrim(full_name)) between 2 and 120),
  created_at timestamptz not null default now()
);

create table public.event_memberships (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('admin', 'registrasi', 'petugas', 'verifikator', 'koordinator', 'petugas_cetak')),
  station_id uuid,
  status text not null default 'active' check (status in ('active', 'revoked')),
  created_at timestamptz not null default now(),
  unique (event_id, user_id),
  unique (id, event_id),
  foreign key (station_id, event_id) references public.event_stations (id, event_id),
  constraint membership_station_chk check (
    (role = 'petugas' and station_id is not null)
    or (role <> 'petugas' and station_id is null)
  )
);

create index event_memberships_user_idx on public.event_memberships (user_id) where status = 'active';

create table public.participants (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  participant_no text not null check (participant_no ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$'),
  full_name text not null check (char_length(btrim(full_name)) between 2 and 120),
  class_id uuid not null,
  group_id uuid not null,
  sex text not null default 'tidak_dicatat' check (sex in ('L', 'P', 'tidak_dicatat')),
  birth_date date,
  qr_token text not null check (qr_token ~ '^[0-9a-f]{32}$'),
  created_at timestamptz not null default now(),
  unique (event_id, participant_no),
  unique (event_id, qr_token),
  unique (id, event_id),
  foreign key (class_id, event_id) references public.event_classes (id, event_id),
  foreign key (group_id, event_id) references public.event_groups (id, event_id),
  constraint birth_date_chk check (birth_date is null or birth_date >= date '1990-01-01')
);

create index participants_event_class_idx on public.participants (event_id, class_id);
create index participants_event_no_idx on public.participants (event_id, participant_no);

create table public.examinations (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  participant_id uuid not null,
  station_id uuid not null,
  status text not null default 'belum_diperiksa' check (status in ('belum_diperiksa', 'dalam_proses', 'selesai', 'tidak_dilakukan')),
  outcome text not null default 'belum_dinilai' check (outcome in ('belum_dinilai', 'normal', 'kelainan', 'tidak_diperiksa')),
  not_done_reason text,
  recommendation text,
  normal_explicit boolean not null default false,
  examiner_user_id uuid references auth.users (id),
  verified_by uuid references auth.users (id),
  verified_at timestamptz,
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (participant_id, station_id),
  unique (id, event_id),
  foreign key (participant_id, event_id) references public.participants (id, event_id),
  foreign key (station_id, event_id) references public.event_stations (id, event_id),
  constraint examinations_state_chk check (
    (
      status = 'belum_diperiksa'
      and outcome = 'belum_dinilai'
      and not_done_reason is null
      and recommendation is null
      and normal_explicit = false
      and verified_at is null
      and verified_by is null
    )
    or (
      status = 'dalam_proses'
      and outcome = 'belum_dinilai'
      and not_done_reason is null
      and recommendation is null
      and normal_explicit = false
      and verified_at is null
      and verified_by is null
    )
    or (
      status = 'selesai'
      and outcome in ('normal', 'kelainan')
      and not_done_reason is null
      and recommendation in ('tidak_perlu_tindak_lanjut', 'kontrol_rutin', 'rujukan', 'segera')
      and ((outcome = 'normal' and normal_explicit = true) or (outcome = 'kelainan' and normal_explicit = false))
    )
    or (
      status = 'tidak_dilakukan'
      and outcome = 'tidak_diperiksa'
      and recommendation is null
      and normal_explicit = false
      and not_done_reason is not null
      and char_length(btrim(not_done_reason)) >= 3
    )
  ),
  constraint examinations_verify_chk check (
    (verified_at is null and verified_by is null)
    or (
      verified_at is not null
      and verified_by is not null
      and status in ('selesai', 'tidak_dilakukan')
    )
  )
);

create index examinations_event_station_idx on public.examinations (event_id, station_id, status);
create index examinations_participant_idx on public.examinations (participant_id);

create table public.general_results (
  examination_id uuid primary key references public.examinations (id) on delete cascade,
  weight_kg numeric(6,2),
  height_cm numeric(6,1),
  bmi numeric(6,2),
  complaint text,
  physical_findings text,
  other_findings text,
  constraint weight_chk check (weight_kg is null or (weight_kg > 2 and weight_kg < 200)),
  constraint height_chk check (height_cm is null or (height_cm > 40 and height_cm < 220)),
  constraint general_text_chk check (
    (complaint is null or char_length(complaint) <= 2000)
    and (physical_findings is null or char_length(physical_findings) <= 2000)
    and (other_findings is null or char_length(other_findings) <= 2000)
  )
);

create table public.dental_tooth_status (
  id uuid primary key default gen_random_uuid(),
  examination_id uuid not null references public.examinations (id) on delete cascade,
  fdi smallint not null,
  presence text not null check (presence in (
    'ada', 'belum_erupsi', 'hilang_karies', 'hilang_fisiologis', 'hilang_lain', 'persistensi', 'gangguan_erupsi'
  )),
  unique (examination_id, fdi),
  constraint fdi_chk check (public.is_valid_fdi(fdi))
);

create table public.dental_findings (
  id uuid primary key default gen_random_uuid(),
  examination_id uuid not null references public.examinations (id) on delete cascade,
  finding_code text not null check (finding_code in (
    'karies', 'karies_berulang', 'tambalan', 'sisa_akar', 'fraktur', 'goyang_patologis', 'resesi_gingiva',
    'kalkulus', 'plak', 'gingivitis', 'abses', 'maloklusi', 'kelainan_mukosa', 'kebersihan_mulut'
  )),
  location_type text not null check (location_type in ('gigi', 'sextant', 'anatomis', 'menyeluruh')),
  fdi smallint,
  sextant text check (sextant is null or sextant in ('S1', 'S2', 'S3', 'S4', 'S5', 'S6')),
  anatomical_site text check (anatomical_site is null or anatomical_site in (
    'mukosa_bibir_atas', 'mukosa_bibir_bawah', 'bukal_kanan', 'bukal_kiri', 'lidah', 'dasar_mulut', 'palatum', 'gingiva'
  )),
  filling_has_caries boolean,
  hygiene text check (hygiene is null or hygiene in ('baik', 'sedang', 'buruk')),
  malocclusion text check (malocclusion is null or malocclusion in (
    'crowding', 'spacing', 'anterior_crossbite', 'posterior_crossbite', 'open_bite', 'deep_bite', 'lainnya'
  )),
  lesion text check (lesion is null or lesion in ('ulkus', 'pembengkakan', 'lesi_putih', 'lesi_merah', 'lainnya')),
  detail text check (detail is null or char_length(detail) <= 500),
  created_at timestamptz not null default now(),
  constraint dental_shape_chk check (public.dental_finding_shape_ok(
    finding_code, location_type, fdi, sextant, anatomical_site, filling_has_caries, hygiene, malocclusion, lesion
  )),
  unique nulls not distinct (
    examination_id, finding_code, location_type, fdi, sextant, anatomical_site, filling_has_caries, hygiene, malocclusion, lesion
  )
);

create index dental_findings_exam_idx on public.dental_findings (examination_id, fdi);

create table public.dental_exam_meta (
  examination_id uuid primary key references public.examinations (id) on delete cascade,
  explicit_normal_recorded boolean not null default false,
  protocol_complete boolean not null default false,
  index_status text not null default 'tidak_tersedia' check (index_status in ('tidak_tersedia', 'parsial', 'lengkap')),
  dmft_d smallint,
  dmft_m smallint,
  dmft_f smallint,
  dmft_total smallint,
  perm_d smallint,
  perm_m smallint,
  perm_f smallint,
  perm_total smallint,
  index_note text,
  constraint index_numbers_chk check (
    (
      index_status = 'lengkap'
      and dmft_d is not null and dmft_m is not null and dmft_f is not null and dmft_total is not null
      and perm_d is not null and perm_m is not null and perm_f is not null and perm_total is not null
      and dmft_total = dmft_d + dmft_m + dmft_f
      and perm_total = perm_d + perm_m + perm_f
    )
    or (
      index_status <> 'lengkap'
      and dmft_d is null and dmft_m is null and dmft_f is null and dmft_total is null
      and perm_d is null and perm_m is null and perm_f is null and perm_total is null
    )
  )
);

create table public.ent_results (
  examination_id uuid primary key references public.examinations (id) on delete cascade,
  hearing_performed boolean not null default false,
  hearing_method text,
  hearing_right text,
  hearing_left text,
  hearing_impression text not null default 'tidak_dilakukan' check (hearing_impression in ('tidak_dilakukan', 'normal', 'kelainan')),
  notes text,
  constraint hearing_chk check (
    (
      hearing_performed = false
      and hearing_method is null
      and hearing_right is null
      and hearing_left is null
      and hearing_impression = 'tidak_dilakukan'
    )
    or (
      hearing_performed = true
      and hearing_method is not null
      and char_length(btrim(hearing_method)) > 0
      and hearing_impression in ('normal', 'kelainan')
      and (
        hearing_impression = 'kelainan'
        or (
          hearing_right is not null and hearing_left is not null
          and char_length(btrim(hearing_right)) > 0
          and char_length(btrim(hearing_left)) > 0
        )
      )
    )
  )
);

create table public.ent_findings (
  id uuid primary key default gen_random_uuid(),
  examination_id uuid not null references public.examinations (id) on delete cascade,
  code text not null,
  side text not null,
  detail text,
  unique (examination_id, code, side),
  constraint ent_shape_chk check (public.ent_finding_ok(code, side))
);

create table public.eye_results (
  examination_id uuid primary key references public.examinations (id) on delete cascade,
  method text,
  distance_m numeric(4,2),
  correction text check (correction is null or correction in ('tanpa_koreksi', 'dengan_koreksi')),
  visus_od text,
  visus_os text,
  refraction_performed boolean not null default false,
  refraction_od text,
  refraction_os text,
  notes text,
  constraint visus_od_chk check (visus_od is null or public.is_valid_visus(visus_od)),
  constraint visus_os_chk check (visus_os is null or public.is_valid_visus(visus_os)),
  constraint distance_chk check (distance_m is null or (distance_m > 0 and distance_m <= 6)),
  constraint refraction_chk check (refraction_performed or (refraction_od is null and refraction_os is null))
);

create table public.eye_findings (
  id uuid primary key default gen_random_uuid(),
  examination_id uuid not null references public.examinations (id) on delete cascade,
  code text not null check (code in ('penurunan_visus', 'dugaan_refraksi', 'strabismus', 'lainnya')),
  side text not null check (side in ('OD', 'OS', 'bilateral')),
  detail text,
  unique (examination_id, code, side)
);

create table public.audit_events (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_id uuid,
  event_id uuid,
  action text not null,
  object_type text not null,
  object_id uuid,
  version integer
);

create index audit_events_event_idx on public.audit_events (event_id, occurred_at);

create table public.report_print_jobs (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  participant_id uuid not null,
  report_version integer not null check (report_version > 0),
  status text not null check (status in ('printed', 'reprinted')),
  printed_by uuid references auth.users (id),
  printed_at timestamptz not null default now(),
  foreign key (participant_id, event_id) references public.participants (id, event_id)
);

create index report_print_jobs_participant_idx on public.report_print_jobs (participant_id, printed_at);

create table public.mutation_receipts (
  id uuid primary key,
  actor_id uuid not null,
  examination_id uuid not null references public.examinations (id) on delete cascade,
  result_version integer not null,
  created_at timestamptz not null default now()
);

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
  v_tooth_count integer;
  v_finding_count integer;
  v_orphan integer;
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
begin
  select e.status into v_status from public.examinations e where e.id = p_exam;
  select count(*) into v_tooth_count from public.dental_tooth_status t where t.examination_id = p_exam;
  select count(*) into v_finding_count from public.dental_findings f where f.examination_id = p_exam;
  select count(*) into v_orphan
  from public.dental_findings f
  where f.examination_id = p_exam
    and f.fdi is not null
    and not exists (
      select 1 from public.dental_tooth_status t
      where t.examination_id = p_exam and t.fdi = f.fdi
    );

  if v_status is distinct from 'selesai' or p_protocol is distinct from true or v_tooth_count = 0 or v_orphan > 0 then
    index_status := case when v_tooth_count = 0 and v_finding_count = 0 then 'tidak_tersedia' else 'parsial' end;
    index_note := case
      when index_status = 'tidak_tersedia' then 'Belum ada pencatatan gigi.'
      else 'Indeks dmft/DMFT tidak dihitung dari odontogram yang belum lengkap.'
    end;
    return next;
    return;
  end if;

  for rec in
    select t.fdi, t.presence from public.dental_tooth_status t where t.examination_id = p_exam
  loop
    v_primary := rec.fdi >= 51;
    if rec.presence = 'hilang_karies' then
      if v_primary then v_m := v_m + 1; else v_pm := v_pm + 1; end if;
      continue;
    end if;
    if rec.presence in ('hilang_fisiologis', 'hilang_lain', 'belum_erupsi') then
      continue;
    end if;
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
    end if;
  end loop;

  index_status := 'lengkap';
  dmft_d := v_d;
  dmft_m := v_m;
  dmft_f := v_f;
  dmft_total := v_d + v_m + v_f;
  perm_d := v_pd;
  perm_m := v_pm;
  perm_f := v_pf;
  perm_total := v_pd + v_pm + v_pf;
  index_note := 'Sisa akar dihitung sebagai karies (d/D). Angka ini belum statistik resmi sebelum dokter gigi mengonfirmasi kriteria.';
  return next;
end;
$$;

create or replace function public.tg_dental_meta_recompute()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  rec record;
begin
  select * into rec from public.compute_dental_index(new.examination_id, new.protocol_complete);
  new.index_status := rec.index_status;
  new.dmft_d := rec.dmft_d;
  new.dmft_m := rec.dmft_m;
  new.dmft_f := rec.dmft_f;
  new.dmft_total := rec.dmft_total;
  new.perm_d := rec.perm_d;
  new.perm_m := rec.perm_m;
  new.perm_f := rec.perm_f;
  new.perm_total := rec.perm_total;
  new.index_note := rec.index_note;
  return new;
end;
$$;

create trigger dental_meta_recompute
before insert or update on public.dental_exam_meta
for each row execute function public.tg_dental_meta_recompute();

create or replace function public.recompute_dental_meta(p_exam uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
begin
  select s.code into v_code
  from public.examinations e
  join public.event_stations s on s.id = e.station_id
  where e.id = p_exam;
  if v_code is distinct from 'gigi' then
    return;
  end if;
  insert into public.dental_exam_meta (examination_id)
  values (p_exam)
  on conflict (examination_id) do update
    set examination_id = excluded.examination_id;
end;
$$;

create or replace function public.tg_touch_dental()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.recompute_dental_meta(new.examination_id);
  return new;
end;
$$;

create trigger dental_findings_touch
after insert or update on public.dental_findings
for each row execute function public.tg_touch_dental();

create trigger dental_teeth_touch
after insert or update on public.dental_tooth_status
for each row execute function public.tg_touch_dental();

create or replace function public.tg_finding_presence_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_presence text;
begin
  if new.fdi is null or new.location_type <> 'gigi' then
    return new;
  end if;
  select presence into v_presence
  from public.dental_tooth_status
  where examination_id = new.examination_id and fdi = new.fdi;
  if v_presence in ('belum_erupsi', 'hilang_karies', 'hilang_fisiologis', 'hilang_lain')
     and new.finding_code in (
       'karies', 'karies_berulang', 'tambalan', 'sisa_akar', 'fraktur', 'goyang_patologis',
       'resesi_gingiva', 'kalkulus', 'plak', 'gingivitis', 'abses'
     ) then
    raise exception 'tooth_status_conflict' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger dental_finding_presence
before insert or update on public.dental_findings
for each row execute function public.tg_finding_presence_guard();

create or replace function public.tg_tooth_presence_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.presence in ('belum_erupsi', 'hilang_karies', 'hilang_fisiologis', 'hilang_lain')
     and exists (
       select 1 from public.dental_findings f
       where f.examination_id = new.examination_id
         and f.fdi = new.fdi
         and f.location_type = 'gigi'
         and f.finding_code in (
           'karies', 'karies_berulang', 'tambalan', 'sisa_akar', 'fraktur', 'goyang_patologis',
           'resesi_gingiva', 'kalkulus', 'plak', 'gingivitis', 'abses'
         )
     ) then
    raise exception 'tooth_status_conflict' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger dental_tooth_presence
before insert or update on public.dental_tooth_status
for each row execute function public.tg_tooth_presence_guard();

create or replace function public.tg_station_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_code text;
begin
  select s.code into v_code
  from public.examinations e
  join public.event_stations s on s.id = e.station_id
  where e.id = new.examination_id;
  if v_code is distinct from tg_argv[0] then
    raise exception 'wrong_station' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger general_station before insert or update on public.general_results
for each row execute function public.tg_station_guard('umum');
create trigger dental_tooth_station before insert or update on public.dental_tooth_status
for each row execute function public.tg_station_guard('gigi');
create trigger dental_finding_station before insert or update on public.dental_findings
for each row execute function public.tg_station_guard('gigi');
create trigger dental_meta_station before insert or update on public.dental_exam_meta
for each row execute function public.tg_station_guard('gigi');
create trigger ent_station before insert or update on public.ent_results
for each row execute function public.tg_station_guard('tht');
create trigger ent_finding_station before insert or update on public.ent_findings
for each row execute function public.tg_station_guard('tht');
create trigger eye_station before insert or update on public.eye_results
for each row execute function public.tg_station_guard('mata');
create trigger eye_finding_station before insert or update on public.eye_findings
for each row execute function public.tg_station_guard('mata');

create or replace function public.tg_general_bmi()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.weight_kg is not null and new.height_cm is not null then
    new.bmi := round(new.weight_kg / power(new.height_cm / 100.0, 2), 2);
  else
    new.bmi := null;
  end if;
  return new;
end;
$$;

create trigger general_bmi before insert or update on public.general_results
for each row execute function public.tg_general_bmi();

create or replace function public.tg_participant_guard()
returns trigger
language plpgsql
set search_path = public, extensions
as $$
begin
  if new.birth_date is not null and new.birth_date > current_date then
    raise exception 'birth_date_future' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' then
    if new.qr_token is null or new.qr_token !~ '^[0-9a-f]{32}$' then
      new.qr_token := encode(extensions.gen_random_bytes(16), 'hex');
    end if;
  else
    new.qr_token := old.qr_token;
    new.event_id := old.event_id;
    new.id := old.id;
  end if;
  return new;
end;
$$;

create trigger participant_guard before insert or update on public.participants
for each row execute function public.tg_participant_guard();

create or replace function private.tg_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event uuid;
  v_id uuid;
  v_version integer;
begin
  if tg_table_name = 'examinations' then
    v_event := coalesce(new.event_id, old.event_id);
    v_id := coalesce(new.id, old.id);
    v_version := new.version;
  elsif tg_table_name = 'participants' then
    v_event := coalesce(new.event_id, old.event_id);
    v_id := coalesce(new.id, old.id);
  elsif tg_table_name = 'event_memberships' then
    v_event := coalesce(new.event_id, old.event_id);
    v_id := coalesce(new.id, old.id);
  elsif tg_table_name = 'report_print_jobs' then
    v_event := coalesce(new.event_id, old.event_id);
    v_id := coalesce(new.id, old.id);
    v_version := new.report_version;
  end if;
  insert into public.audit_events (actor_id, event_id, action, object_type, object_id, version)
  values (auth.uid(), v_event, tg_op, tg_table_name, v_id, v_version);
  return coalesce(new, old);
end;
$$;

create trigger examinations_audit after insert or update or delete on public.examinations
for each row execute function private.tg_audit();
create trigger participants_audit after insert or update or delete on public.participants
for each row execute function private.tg_audit();
create trigger memberships_audit after insert or update or delete on public.event_memberships
for each row execute function private.tg_audit();
create trigger print_jobs_audit after insert or update or delete on public.report_print_jobs
for each row execute function private.tg_audit();

revoke all on all tables in schema public from public, anon, authenticated;
