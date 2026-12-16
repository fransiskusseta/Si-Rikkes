-- Usernames for staff login. Idempotent. Does not change existing grants
-- except the new functions below.
-- Mapped accounts (applied against the live auth users):
--   seta.fransiskus+umum@gmail.com -> umum
--   seta.fransiskus+gigi@gmail.com -> gigi
--   seta.fransiskus+tht@gmail.com  -> tht
--   seta.fransiskus+mata@gmail.com -> mata
--   seta.fransiskus+verif@gmail.com -> verif
--   seta.fransiskus@gmail.com (active admin) -> admin

alter table public.staff_profiles
  add column if not exists username text;

alter table public.staff_profiles
  drop constraint if exists staff_profiles_username_format;

alter table public.staff_profiles
  add constraint staff_profiles_username_format
  check (username is null or username ~ '^[a-z0-9._-]{3,32}$');

create unique index if not exists staff_profiles_username_lower_idx
  on public.staff_profiles (lower(username));

insert into public.staff_profiles (user_id, full_name, username)
select u.id,
  case lower(u.email)
    when 'seta.fransiskus+umum@gmail.com' then 'Petugas Umum'
    when 'seta.fransiskus+gigi@gmail.com' then 'Petugas Gigi'
    when 'seta.fransiskus+tht@gmail.com' then 'Petugas THT'
    when 'seta.fransiskus+mata@gmail.com' then 'Petugas Mata'
    when 'seta.fransiskus+verif@gmail.com' then 'Verifikator'
    when 'seta.fransiskus@gmail.com' then 'Admin'
  end,
  case lower(u.email)
    when 'seta.fransiskus+umum@gmail.com' then 'umum'
    when 'seta.fransiskus+gigi@gmail.com' then 'gigi'
    when 'seta.fransiskus+tht@gmail.com' then 'tht'
    when 'seta.fransiskus+mata@gmail.com' then 'mata'
    when 'seta.fransiskus+verif@gmail.com' then 'verif'
    when 'seta.fransiskus@gmail.com' then 'admin'
  end
from auth.users u
where lower(u.email) in (
  'seta.fransiskus+umum@gmail.com',
  'seta.fransiskus+gigi@gmail.com',
  'seta.fransiskus+tht@gmail.com',
  'seta.fransiskus+mata@gmail.com',
  'seta.fransiskus+verif@gmail.com',
  'seta.fransiskus@gmail.com'
)
  and exists (
    select 1 from public.event_memberships m
    where m.user_id = u.id and m.status = 'active'
      and (
        lower(u.email) <> 'seta.fransiskus@gmail.com'
        or m.role = 'admin'
      )
  )
on conflict (user_id) do update
  set username = excluded.username
  where staff_profiles.username is null
     or staff_profiles.username = excluded.username;

create or replace function public.resolve_login(p_username text)
returns text
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
  select u.email
  from public.staff_profiles sp
  join auth.users u on u.id = sp.user_id
  where sp.username = lower(btrim(coalesce(p_username, '')))
    and sp.username ~ '^[a-z0-9._-]{3,32}$'
  limit 1;
$$;

revoke all on function public.resolve_login(text) from public;
grant execute on function public.resolve_login(text) to anon, authenticated;

create or replace function public.set_staff_username(p_user_id uuid, p_username text)
returns void
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_name text := lower(btrim(coalesce(p_username, '')));
begin
  if auth.uid() is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  if v_name !~ '^[a-z0-9._-]{3,32}$' then
    raise exception 'invalid_username' using errcode = '23514';
  end if;
  if not exists (
    select 1
    from public.event_memberships mine
    join public.event_memberships theirs on theirs.event_id = mine.event_id
    where mine.user_id = auth.uid()
      and mine.role = 'admin'
      and mine.status = 'active'
      and theirs.user_id = p_user_id
      and theirs.status = 'active'
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.staff_profiles sp
    where sp.username = v_name and sp.user_id is distinct from p_user_id
  ) then
    raise exception 'username_taken' using errcode = '23505';
  end if;
  update public.staff_profiles
  set username = v_name
  where user_id = p_user_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
end;
$$;

revoke all on function public.set_staff_username(uuid, text) from public;
grant execute on function public.set_staff_username(uuid, text) to authenticated;

create or replace function public.add_event_member_by_email(
  p_event_id uuid,
  p_email text,
  p_role text,
  p_station_code text default null,
  p_full_name text default null
) returns uuid
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_user uuid;
  v_name text;
  v_key text := btrim(coalesce(p_email, ''));
begin
  if auth.uid() is null or private.member_role(p_event_id) is distinct from 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if position('@' in v_key) > 0 then
    select u.id into v_user
    from auth.users u
    where lower(u.email) = lower(v_key);
  else
    select sp.user_id into v_user
    from public.staff_profiles sp
    where sp.username = lower(v_key);
  end if;
  if v_user is null then
    raise exception 'akun tidak ditemukan' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.event_memberships m
    where m.event_id = p_event_id and m.user_id = v_user
  ) then
    raise exception 'sudah menjadi anggota' using errcode = '23505';
  end if;
  v_name := nullif(btrim(coalesce(p_full_name, '')), '');
  if v_name is null then
    v_name := split_part(v_key, '@', 1);
  end if;
  return public.add_membership(p_event_id, v_user, p_role, p_station_code, v_name);
exception
  when unique_violation then
    raise exception 'sudah menjadi anggota' using errcode = '23505';
end;
$$;

revoke all on function public.add_event_member_by_email(uuid, text, text, text, text) from public, anon;
grant execute on function public.add_event_member_by_email(uuid, text, text, text, text) to authenticated;

create or replace function public.list_event_staff(p_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_catalog
as $$
begin
  if auth.uid() is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  if private.member_role(p_event_id) is distinct from 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'user_id', m.user_id,
      'full_name', coalesce(sp.full_name, ''),
      'username', coalesce(sp.username, ''),
      'email', coalesce(u.email, ''),
      'role', m.role,
      'station_code', s.code,
      'status', m.status
    ) order by coalesce(sp.full_name, u.email))
    from public.event_memberships m
    left join public.staff_profiles sp on sp.user_id = m.user_id
    left join auth.users u on u.id = m.user_id
    left join public.event_stations s on s.id = m.station_id
    where m.event_id = p_event_id and m.status = 'active'
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.list_event_staff(uuid) from public, anon;
grant execute on function public.list_event_staff(uuid) to authenticated, service_role;

do $$
declare
  role_name text;
begin
  foreach role_name in array array['postgres', 'supabase_admin', current_user]
  loop
    if role_name is null or role_name = '' then
      continue;
    end if;
    if not exists (select 1 from pg_roles where rolname = role_name) then
      raise notice 'role % does not exist; default privileges left unchanged', role_name;
      continue;
    end if;
    begin
      execute format(
        'alter default privileges for role %I in schema public revoke execute on functions from public',
        role_name
      );
      raise notice 'future function execute revoked from public for role %', role_name;
    exception
      when insufficient_privilege then
        raise notice 'no permission to change default privileges for role %', role_name;
    end;
  end loop;
end;
$$;
