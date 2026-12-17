-- Idempotent test staff for event 30cd5838-4d10-4f00-93ef-a2c61550e658.
-- Auth users must already exist. This file does not create auth.users.
--
-- Roles that exist on event_memberships:
--   admin, registrasi, petugas, verifikator, koordinator, petugas_cetak
-- petugas requires station_id of a row in event_stations for this event.
-- Every other role requires station_id null.
-- There is no role named validator or examiner. The signer is verifikator.
-- The person who types a post is petugas on that station (umum, gigi, tht, mata).
-- This file does not create koordinator, petugas_cetak, or admin.

do $staff$
declare
  v_event constant uuid := '30cd5838-4d10-4f00-93ef-a2c61550e658';
  rec record;
  v_user uuid;
  v_station uuid;
  v_known constant text[] := array['admin', 'registrasi', 'petugas', 'verifikator', 'koordinator', 'petugas_cetak'];
begin
  if not exists (select 1 from public.events where id = v_event) then
    raise exception 'event % tidak ada di public.events', v_event;
  end if;

  for rec in
    select * from (values
      ('seta.fransiskus+umum@gmail.com', 'Petugas Umum Uji', 'petugas', 'umum'),
      ('seta.fransiskus+gigi@gmail.com', 'Petugas Gigi Uji', 'petugas', 'gigi'),
      ('seta.fransiskus+tht@gmail.com', 'Petugas THT Uji', 'petugas', 'tht'),
      ('seta.fransiskus+mata@gmail.com', 'Petugas Mata Uji', 'petugas', 'mata'),
      ('seta.fransiskus+verif@gmail.com', 'Verifikator Uji', 'verifikator', null),
      ('seta.fransiskus+registrasi@gmail.com', 'Registrasi Uji', 'registrasi', null)
    ) as t(email, full_name, role_name, station_code)
  loop
    if not (rec.role_name = any (v_known)) then
      raise notice 'peran % tidak ada di skema, % dilewati', rec.role_name, rec.email;
      continue;
    end if;

    select u.id into v_user
    from auth.users as u
    where lower(u.email) = lower(rec.email);

    if v_user is null then
      raise notice 'auth user % tidak ada, dilewati', rec.email;
      continue;
    end if;

    v_station := null;
    if rec.role_name = 'petugas' then
      select s.id into v_station
      from public.event_stations as s
      where s.event_id = v_event and s.code = rec.station_code;
      if v_station is null then
        raise notice 'pos % tidak ada pada event, % dilewati', rec.station_code, rec.email;
        continue;
      end if;
    end if;

    insert into public.staff_profiles (user_id, full_name)
    values (v_user, rec.full_name)
    on conflict (user_id) do update
      set full_name = excluded.full_name;

    insert into public.event_memberships (event_id, user_id, role, station_id, status)
    values (v_event, v_user, rec.role_name, v_station, 'active')
    on conflict (event_id, user_id) do update
      set role = excluded.role,
          station_id = excluded.station_id,
          status = excluded.status;

    raise notice 'keanggotaan % peran % pos %', rec.email, rec.role_name, coalesce(rec.station_code, '-');
  end loop;
end
$staff$;
