-- 4/60 is a Snellen line below 6/60. The other low-vision chips store
-- values this function already accepted: 5/60, 3/60, 2/60, 1/60, CF, HM, LP.

create or replace function public.is_valid_visus(p_value text)
returns boolean
language sql
immutable
set search_path = public, pg_catalog
as $$
  select p_value ~ '^(6|5)/(3|4|5|6|7\.5|9|12|18|24|36|48|60|120)$'
      or p_value in ('CF', 'HM', 'LP', 'NLP', '1/60', '2/60', '3/60', '4/60');
$$;
