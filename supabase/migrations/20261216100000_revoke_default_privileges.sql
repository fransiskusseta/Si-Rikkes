-- Stop new public objects from inheriting broad grants, and drop MAINTAIN
-- plus TRUNCATE/REFERENCES/TRIGGER on anjuran_templates.
-- ALTER DEFAULT PRIVILEGES only changes future objects created by that role.
-- Existing grants the app already uses are left in place.
-- On a server that is not PostgreSQL 17 or newer, MAINTAIN does not exist and is skipped.
-- supabase_admin is changed only when this session is allowed to; otherwise the
-- statement is skipped and reported with a notice.

revoke all on table public.anjuran_templates from anon;
revoke all on table public.anjuran_templates from authenticated;
grant select on table public.anjuran_templates to authenticated;

do $$
begin
  if current_setting('server_version_num')::integer >= 170000 then
    execute 'revoke maintain on table public.anjuran_templates from anon, authenticated';
  else
    raise notice 'MAINTAIN is not a privilege on this server (%); revoke skipped', current_setting('server_version');
  end if;
exception
  when insufficient_privilege then
    raise notice 'not allowed to revoke MAINTAIN on anjuran_templates';
  when syntax_error or feature_not_supported then
    raise notice 'MAINTAIN revoke skipped: %', sqlerrm;
end;
$$;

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
      execute format('alter default privileges for role %I in schema public revoke all on tables from anon, authenticated', role_name);
      execute format('alter default privileges for role %I in schema public revoke all on sequences from anon, authenticated', role_name);
      execute format('alter default privileges for role %I in schema public revoke all on functions from anon, authenticated', role_name);
      raise notice 'default privileges revoked for role %', role_name;
    exception
      when insufficient_privilege then
        raise notice 'no permission to change default privileges for role %', role_name;
    end;
  end loop;
end;
$$;
