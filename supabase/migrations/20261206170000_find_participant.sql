-- One indexed lookup for the station search box.
-- participant_no and qr_token are already unique per event, so each branch hits one index.

create or replace function public.find_participant(p_event_id uuid, p_query text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_query text := btrim(coalesce(p_query, ''));
  v_row record;
begin
  if auth.uid() is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  if private.member_role(p_event_id) is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_query ~ '^[0-9a-fA-F]{32}$' then
    select p.id, p.full_name, p.participant_no, p.sex, p.birth_date, c.name as class_name, e.event_date
      into v_row
    from public.participants p
    join public.event_classes c on c.id = p.class_id
    join public.events e on e.id = p.event_id
    where p.event_id = p_event_id and p.qr_token = lower(v_query);
  else
    select p.id, p.full_name, p.participant_no, p.sex, p.birth_date, c.name as class_name, e.event_date
      into v_row
    from public.participants p
    join public.event_classes c on c.id = p.class_id
    join public.events e on e.id = p.event_id
    where p.event_id = p_event_id and p.participant_no = v_query;
  end if;
  if v_row.id is null then
    return null;
  end if;
  return jsonb_build_object(
    'id', v_row.id,
    'full_name', v_row.full_name,
    'participant_no', v_row.participant_no,
    'sex', v_row.sex,
    'birth_date', v_row.birth_date,
    'class_name', v_row.class_name,
    'event_date', v_row.event_date
  );
end;
$$;

revoke all on function public.find_participant(uuid, text) from public, anon;
grant execute on function public.find_participant(uuid, text) to authenticated, service_role;
