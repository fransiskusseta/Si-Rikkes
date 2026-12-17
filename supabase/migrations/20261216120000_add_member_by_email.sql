-- An event admin adds a person who already has an auth account, by email.
-- Non-admins get the same refusal whether or not the email exists.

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
begin
  if auth.uid() is null or private.member_role(p_event_id) is distinct from 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select u.id into v_user
  from auth.users u
  where lower(u.email) = lower(btrim(coalesce(p_email, '')));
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
    v_name := split_part(btrim(p_email), '@', 1);
  end if;
  return public.add_membership(p_event_id, v_user, p_role, p_station_code, v_name);
exception
  when unique_violation then
    raise exception 'sudah menjadi anggota' using errcode = '23505';
end;
$$;

revoke all on function public.add_event_member_by_email(uuid, text, text, text, text) from public, anon;
grant execute on function public.add_event_member_by_email(uuid, text, text, text, text) to authenticated;
