-- First admin for the event already created on oebrrokxmtlbkzrggrlc.
-- Run once in the Supabase SQL editor (postgres), after the Auth user exists.
-- Public sign-up stays off. Replace v_email before running.
--
-- Checked against the schema:
--   public.staff_profiles.user_id references auth.users(id) and is the primary key.
--   full_name is required, 2–120 characters. There is no FK from memberships to profiles,
--   but the app reads the name from this row.
--   public.event_memberships.role = 'admin' requires station_id is null
--   (membership_station_chk). status is 'active' or 'revoked'.
--   unique (event_id, user_id). user_id references auth.users(id).

do $bootstrap$
declare
  v_email constant text := 'admin@example.com';
  v_name constant text := 'Admin SI-RIKKES';
  v_event constant uuid := '30cd5838-4d10-4f00-93ef-a2c61550e658';
  v_user uuid;
begin
  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'full_name harus 2–120 karakter';
  end if;

  if not exists (select 1 from public.events where id = v_event) then
    raise exception 'event % tidak ada di public.events', v_event;
  end if;

  select u.id into v_user
  from auth.users as u
  where lower(u.email) = lower(v_email);

  if v_user is null then
    raise exception 'tidak ada auth.users dengan email %', v_email;
  end if;

  insert into public.staff_profiles (user_id, full_name)
  values (v_user, v_name)
  on conflict (user_id) do update
    set full_name = excluded.full_name;

  insert into public.event_memberships (event_id, user_id, role, station_id, status)
  values (v_event, v_user, 'admin', null, 'active')
  on conflict (event_id, user_id) do update
    set role = excluded.role,
        station_id = excluded.station_id,
        status = excluded.status;
end
$bootstrap$;
