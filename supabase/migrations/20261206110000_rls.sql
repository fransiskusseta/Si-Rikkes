-- Least-privilege RLS. anon has no table privileges. Roles come from event_memberships, not user_metadata.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
end $$;

create or replace function private.member_role(p_event uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select m.role
  from public.event_memberships m
  where m.event_id = p_event
    and m.user_id = auth.uid()
    and m.status = 'active'
  limit 1;
$$;

create or replace function private.member_station(p_event uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select m.station_id
  from public.event_memberships m
  where m.event_id = p_event
    and m.user_id = auth.uid()
    and m.status = 'active'
  limit 1;
$$;

revoke all on function private.member_role(uuid) from public, anon;
revoke all on function private.member_station(uuid) from public, anon;
grant execute on function private.member_role(uuid) to authenticated;
grant execute on function private.member_station(uuid) to authenticated;

alter table public.events enable row level security;
alter table public.events force row level security;
alter table public.event_stations enable row level security;
alter table public.event_stations force row level security;
alter table public.event_classes enable row level security;
alter table public.event_classes force row level security;
alter table public.event_groups enable row level security;
alter table public.event_groups force row level security;
alter table public.staff_profiles enable row level security;
alter table public.staff_profiles force row level security;
alter table public.event_memberships enable row level security;
alter table public.event_memberships force row level security;
alter table public.participants enable row level security;
alter table public.participants force row level security;
alter table public.examinations enable row level security;
alter table public.examinations force row level security;
alter table public.general_results enable row level security;
alter table public.general_results force row level security;
alter table public.dental_tooth_status enable row level security;
alter table public.dental_tooth_status force row level security;
alter table public.dental_findings enable row level security;
alter table public.dental_findings force row level security;
alter table public.dental_exam_meta enable row level security;
alter table public.dental_exam_meta force row level security;
alter table public.ent_results enable row level security;
alter table public.ent_results force row level security;
alter table public.ent_findings enable row level security;
alter table public.ent_findings force row level security;
alter table public.eye_results enable row level security;
alter table public.eye_results force row level security;
alter table public.eye_findings enable row level security;
alter table public.eye_findings force row level security;
alter table public.audit_events enable row level security;
alter table public.audit_events force row level security;
alter table public.report_print_jobs enable row level security;
alter table public.report_print_jobs force row level security;
alter table public.mutation_receipts enable row level security;
alter table public.mutation_receipts force row level security;

create policy events_select on public.events
for select to authenticated
using (private.member_role(id) is not null);

create policy events_update on public.events
for update to authenticated
using (private.member_role(id) = 'admin')
with check (private.member_role(id) = 'admin');

create policy stations_select on public.event_stations
for select to authenticated
using (private.member_role(event_id) is not null);

create policy stations_write on public.event_stations
for insert to authenticated
with check (private.member_role(event_id) = 'admin');

create policy stations_update on public.event_stations
for update to authenticated
using (private.member_role(event_id) = 'admin')
with check (private.member_role(event_id) = 'admin');

create policy classes_select on public.event_classes
for select to authenticated
using (private.member_role(event_id) is not null);

create policy classes_write on public.event_classes
for insert to authenticated
with check (private.member_role(event_id) = 'admin');

create policy classes_update on public.event_classes
for update to authenticated
using (private.member_role(event_id) = 'admin')
with check (private.member_role(event_id) = 'admin');

create policy groups_select on public.event_groups
for select to authenticated
using (private.member_role(event_id) is not null);

create policy groups_write on public.event_groups
for insert to authenticated
with check (private.member_role(event_id) = 'admin');

create policy groups_update on public.event_groups
for update to authenticated
using (private.member_role(event_id) = 'admin')
with check (private.member_role(event_id) = 'admin');

create policy profiles_select on public.staff_profiles
for select to authenticated
using (
  user_id = (select auth.uid())
  or exists (
    select 1
    from public.event_memberships mine
    join public.event_memberships theirs on theirs.event_id = mine.event_id
    where mine.user_id = (select auth.uid())
      and mine.role = 'admin'
      and mine.status = 'active'
      and theirs.user_id = staff_profiles.user_id
  )
);

create policy memberships_select on public.event_memberships
for select to authenticated
using (
  user_id = (select auth.uid())
  or private.member_role(event_id) = 'admin'
);

create policy participants_select on public.participants
for select to authenticated
using (private.member_role(event_id) in ('admin', 'registrasi', 'petugas', 'verifikator', 'petugas_cetak'));

create policy participants_insert on public.participants
for insert to authenticated
with check (private.member_role(event_id) in ('admin', 'registrasi'));

create policy participants_update on public.participants
for update to authenticated
using (private.member_role(event_id) in ('admin', 'registrasi'))
with check (private.member_role(event_id) in ('admin', 'registrasi'));

create policy examinations_select on public.examinations
for select to authenticated
using (
  private.member_role(event_id) in ('admin', 'verifikator', 'registrasi', 'petugas_cetak')
  or (
    private.member_role(event_id) = 'petugas'
    and station_id = private.member_station(event_id)
  )
);

create policy clinical_select on public.general_results
for select to authenticated
using (
  exists (
    select 1 from public.examinations e
    where e.id = general_results.examination_id
      and (
        private.member_role(e.event_id) in ('admin', 'verifikator')
        or (
          private.member_role(e.event_id) = 'petugas'
          and e.station_id = private.member_station(e.event_id)
        )
        or (
          private.member_role(e.event_id) = 'petugas_cetak'
          and e.verified_at is not null
        )
      )
  )
);

create policy dental_tooth_select on public.dental_tooth_status
for select to authenticated
using (
  exists (
    select 1 from public.examinations e
    where e.id = dental_tooth_status.examination_id
      and (
        private.member_role(e.event_id) in ('admin', 'verifikator')
        or (private.member_role(e.event_id) = 'petugas' and e.station_id = private.member_station(e.event_id))
        or (private.member_role(e.event_id) = 'petugas_cetak' and e.verified_at is not null)
      )
  )
);

create policy dental_finding_select on public.dental_findings
for select to authenticated
using (
  exists (
    select 1 from public.examinations e
    where e.id = dental_findings.examination_id
      and (
        private.member_role(e.event_id) in ('admin', 'verifikator')
        or (private.member_role(e.event_id) = 'petugas' and e.station_id = private.member_station(e.event_id))
        or (private.member_role(e.event_id) = 'petugas_cetak' and e.verified_at is not null)
      )
  )
);

create policy dental_meta_select on public.dental_exam_meta
for select to authenticated
using (
  exists (
    select 1 from public.examinations e
    where e.id = dental_exam_meta.examination_id
      and (
        private.member_role(e.event_id) in ('admin', 'verifikator')
        or (private.member_role(e.event_id) = 'petugas' and e.station_id = private.member_station(e.event_id))
        or (private.member_role(e.event_id) = 'petugas_cetak' and e.verified_at is not null)
      )
  )
);

create policy ent_select on public.ent_results
for select to authenticated
using (
  exists (
    select 1 from public.examinations e
    where e.id = ent_results.examination_id
      and (
        private.member_role(e.event_id) in ('admin', 'verifikator')
        or (private.member_role(e.event_id) = 'petugas' and e.station_id = private.member_station(e.event_id))
        or (private.member_role(e.event_id) = 'petugas_cetak' and e.verified_at is not null)
      )
  )
);

create policy ent_finding_select on public.ent_findings
for select to authenticated
using (
  exists (
    select 1 from public.examinations e
    where e.id = ent_findings.examination_id
      and (
        private.member_role(e.event_id) in ('admin', 'verifikator')
        or (private.member_role(e.event_id) = 'petugas' and e.station_id = private.member_station(e.event_id))
        or (private.member_role(e.event_id) = 'petugas_cetak' and e.verified_at is not null)
      )
  )
);

create policy eye_select on public.eye_results
for select to authenticated
using (
  exists (
    select 1 from public.examinations e
    where e.id = eye_results.examination_id
      and (
        private.member_role(e.event_id) in ('admin', 'verifikator')
        or (private.member_role(e.event_id) = 'petugas' and e.station_id = private.member_station(e.event_id))
        or (private.member_role(e.event_id) = 'petugas_cetak' and e.verified_at is not null)
      )
  )
);

create policy eye_finding_select on public.eye_findings
for select to authenticated
using (
  exists (
    select 1 from public.examinations e
    where e.id = eye_findings.examination_id
      and (
        private.member_role(e.event_id) in ('admin', 'verifikator')
        or (private.member_role(e.event_id) = 'petugas' and e.station_id = private.member_station(e.event_id))
        or (private.member_role(e.event_id) = 'petugas_cetak' and e.verified_at is not null)
      )
  )
);

create policy audit_select on public.audit_events
for select to authenticated
using (event_id is not null and private.member_role(event_id) = 'admin');

create policy print_select on public.report_print_jobs
for select to authenticated
using (private.member_role(event_id) in ('admin', 'petugas_cetak', 'verifikator'));

grant usage on schema public to anon, authenticated, service_role;

grant select on
  public.events,
  public.event_stations,
  public.event_classes,
  public.event_groups,
  public.staff_profiles,
  public.event_memberships,
  public.participants,
  public.examinations,
  public.general_results,
  public.dental_tooth_status,
  public.dental_findings,
  public.dental_exam_meta,
  public.ent_results,
  public.ent_findings,
  public.eye_results,
  public.eye_findings,
  public.audit_events,
  public.report_print_jobs
to authenticated;

grant insert, update on public.participants to authenticated;
grant insert, update on public.event_classes, public.event_groups, public.event_stations to authenticated;
grant update on public.events to authenticated;

grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

revoke all on all tables in schema public from anon, public;
