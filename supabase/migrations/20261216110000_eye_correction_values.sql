-- Allow the koreksi chips. Existing rows stay as tanpa_koreksi or dengan_koreksi.

alter table public.eye_results drop constraint if exists eye_results_correction_check;

alter table public.eye_results add constraint eye_results_correction_check
  check (
    correction is null
    or correction in (
      'tanpa_koreksi',
      'dengan_koreksi',
      'kacamata',
      'lensa_kontak',
      'kacamata_tidak_dibawa'
    )
  );
