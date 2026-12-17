-- Additive THT finding codes for tap entry.
-- Old codes stay valid, including hipertrofi_tonsil on side tenggorok.
-- Tonsil size is stored per side: tonsil_t0..tonsil_t4 with side kanan or kiri.

create or replace function public.ent_finding_ok(p_code text, p_side text)
returns boolean
language sql
immutable
set search_path = public, pg_catalog
as $$
  select case
    when p_code in (
      'serumen', 'serumen_sumbatan', 'kelainan_liang', 'kelainan_membran',
      'gangguan_pendengaran', 'visualisasi_tidak_memungkinkan',
      'otitis_eksterna', 'membran_sekret'
    ) then p_side in ('kanan', 'kiri', 'bilateral')
    when p_code in ('kelainan_hidung', 'rinore', 'deviasi_septum', 'konka_hipertrofi', 'polip')
      then p_side = 'hidung'
    when p_code = 'hipertrofi_tonsil' then p_side = 'tenggorok'
    when p_code in ('tonsil_t0', 'tonsil_t1', 'tonsil_t2', 'tonsil_t3', 'tonsil_t4')
      then p_side in ('kanan', 'kiri')
    when p_code = 'faringitis' then p_side in ('kanan', 'kiri', 'tenggorok')
    when p_code = 'lainnya' then p_side in ('kanan', 'kiri', 'bilateral', 'hidung', 'tenggorok')
    else false
  end;
$$;
