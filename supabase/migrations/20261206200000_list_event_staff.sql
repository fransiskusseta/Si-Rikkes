-- One indexed read for Kelola akun. Email stays inside this admin-only function.

create or replace function public.list_event_staff(p_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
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
