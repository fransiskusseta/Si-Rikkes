-- Matches the migration applied directly on oebrrokxmtlbkzrggrlc.
-- Idempotent if this version is not already recorded: revoke and search_path can be set again.

revoke execute on function public.tg_touch_dental() from public, anon, authenticated;

alter function public.is_valid_fdi(integer) set search_path = public, pg_catalog;
alter function public.is_valid_visus(text) set search_path = public, pg_catalog;
alter function public.ent_finding_ok(text, text) set search_path = public, pg_catalog;
alter function public.dental_finding_shape_ok(text, text, smallint, text, text, boolean, text, text, text) set search_path = public, pg_catalog;
