import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import pg from "pg";

const database = process.env.SI_RIKKES_TEST_DB || "si_rikkes_test";
const connectionString = process.env.DATABASE_URL || "";
function clientConfig() {
  if (connectionString) return { connectionString };
  return { host: "/var/run/postgresql", database };
}

function psqlFileOn(dbName, file) {
  execFileSync("psql", ["-d", dbName, "-v", "ON_ERROR_STOP=1", "-q", "-f", file], { stdio: "pipe" });
}

function psqlFile(file) {
  psqlFileOn(database, file);
}

if (process.env.SKIP_DB_SETUP !== "1") {
  execFileSync("dropdb", ["--if-exists", database], { stdio: "pipe" });
  execFileSync("createdb", [database], { stdio: "pipe" });
  psqlFile("supabase/tests/00_local_auth_stub.sql");
  psqlFile("supabase/migrations/20261206100000_schema.sql");
  psqlFile("supabase/migrations/20261206110000_rls.sql");
  psqlFile("supabase/migrations/20261206120000_functions.sql");
  psqlFile("supabase/migrations/20261206130000_harden_trigger_fn_and_search_path.sql");
  psqlFile("supabase/migrations/20261206140000_bmi_for_age_status.sql");
  psqlFile("supabase/migrations/20261206150000_ent_tap_findings.sql");
  psqlFile("supabase/migrations/20261206160000_atomic_station_save.sql");
  psqlFile("supabase/migrations/20261206170000_find_participant.sql");
  psqlFile("supabase/migrations/20261206180000_one_round_trip.sql");
  psqlFile("supabase/migrations/20261206190000_rpc_matches_rls.sql");
  psqlFile("supabase/migrations/20261206200000_list_event_staff.sql");
  psqlFile("supabase/migrations/20261206210000_umum_section_choices.sql");
  psqlFile("supabase/migrations/20261206220000_verification_counts.sql");
  psqlFile("supabase/migrations/20261206230000_list_events_and_print_bundle.sql");
  psqlFile("supabase/migrations/20261206240000_print_bundle_matches_rls.sql");
  psqlFile("supabase/migrations/20261206250000_print_umum_section_choices.sql");
  psqlFile("supabase/migrations/20261207023000_dmft_by_finding.sql");
  psqlFile("supabase/migrations/20261207033000_record_prints.sql");
  psqlFile("supabase/migrations/20261207160000_dashboard_ignores_sextant.sql");
  psqlFile("supabase/migrations/20261207210000_visus_4_60.sql");
  psqlFile("supabase/migrations/20261207230000_anjuran_templates.sql");
  psqlFile("supabase/migrations/20261207240000_anjuran_template_grants.sql");
  psqlFile("supabase/migrations/20261216100000_revoke_default_privileges.sql");
  psqlFile("supabase/migrations/20261216110000_eye_correction_values.sql");
  psqlFile("supabase/migrations/20261216120000_add_member_by_email.sql");
  psqlFile("supabase/migrations/20261216230000_staff_usernames.sql");
  psqlFile("supabase/seed/synthetic.sql");
}

const { Client } = pg;
let passed = 0;
let failed = 0;
const failures = [];

async function check(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`ok  ${name}`);
  } catch (error) {
    failed += 1;
    const message = error instanceof Error ? error.message : String(error);
    failures.push(`${name}: ${message}`);
    console.error(`FAIL ${name}: ${message}`);
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message || "assertion failed");
}

async function withClient(fn) {
  const client = new Client(clientConfig());
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

async function asRole(role, userId, fn) {
  const client = new Client(clientConfig());
  await client.connect();
  try {
    await client.query("begin");
    if (userId) {
      await client.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
      await client.query("select set_config('request.jwt.claim.role', 'authenticated', true)");
    }
    await client.query(`set local role ${role}`);
    const result = await fn(client);
    await client.query("rollback");
    return result;
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

async function expectError(fn, code, text) {
  try {
    await fn();
    throw new Error(`expected ${code} but the call succeeded`);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("expected ")) throw error;
    const pgError = error;
    if (pgError.code !== code) {
      throw new Error(`expected ${code} got ${pgError.code || ""} ${pgError.message}`);
    }
    if (text && !String(pgError.message).includes(text)) {
      throw new Error(`expected message to include ${text}, got ${pgError.message}`);
    }
  }
}

const ids = await withClient(async (client) => {
  const users = Object.fromEntries(
    (await client.query("select email, id from auth.users")).rows.map((row) => [row.email, row.id]),
  );
  const event = (
    await client.query("select id from public.events where school_name = 'SDN 02 Tanjungpinang Kota'")
  ).rows[0].id;
  const event2 = (await client.query("select id from public.events where name = 'Kegiatan sintetis lain'")).rows[0].id;
  async function exam(no, station) {
    const row = (
      await client.query(
        `select e.id, e.version, e.verified_at
         from public.examinations e
         join public.participants p on p.id = e.participant_id
         join public.event_stations s on s.id = e.station_id
         where p.participant_no = $1 and s.code = $2 and p.event_id = $3`,
        [no, station, event],
      )
    ).rows[0];
    if (!row) throw new Error(`missing exam ${no} ${station}`);
    return row;
  }
  return {
    users,
    event,
    event2,
    k201gigi: await exam("K2-01", "gigi"),
    k601gigi: await exam("K6-01", "gigi"),
    k101umum: await exam("K1-01", "umum"),
    k101: (await client.query("select id from public.participants where participant_no = 'K1-01' and event_id = $1", [event])).rows[0].id,
    k601: (await client.query("select id from public.participants where participant_no = 'K6-01' and event_id = $1", [event])).rows[0].id,
  };
});

const gigi = ids.users["petugas-gigi@si-rikkes.invalid"];
const umum = ids.users["petugas-umum@si-rikkes.invalid"];
const admin = ids.users["admin@si-rikkes.invalid"];
const admin2 = ids.users["admin-kegiatan-lain@si-rikkes.invalid"];
const registrasi = ids.users["registrasi@si-rikkes.invalid"];
const koordinator = ids.users["koordinator@si-rikkes.invalid"];
const cetak = ids.users["petugas-cetak@si-rikkes.invalid"];
const verifikator = ids.users["verifikator@si-rikkes.invalid"];
const outsider = ids.users["tanpa-akses@si-rikkes.invalid"];
const petugas2 = ids.users["petugas-kegiatan-lain@si-rikkes.invalid"];

await check("anon cannot read participants", async () => {
  await expectError(
    () => asRole("anon", null, (client) => client.query("select * from public.participants")),
    "42501",
  );
});

await check("a station clerk cannot create an event or list staff emails", async () => {
  await expectError(
    () => asRole("authenticated", umum, (client) => client.query(
      "select public.create_event('Kegiatan petugas', 'sekolah', 'Lokasi', '2026-12-14', 'Instansi', 'Sekolah', null)",
    )),
    "42501",
  );
  await expectError(
    () => asRole("authenticated", umum, (client) => client.query("select public.list_event_staff($1)", [ids.event])),
    "42501",
  );
  const listed = await asRole("authenticated", admin, (client) => client.query("select public.list_event_staff($1) as rows", [ids.event]));
  const accounts = listed.rows[0].rows;
  assert(accounts.some((row) => row.role === "petugas" && row.email && row.email.includes("@")), JSON.stringify(accounts[0]));
  assert(accounts.every((row) => row.status === "active"), "revoked staff must stay off the account list");
});

await check("umum payload returns saved section choices", async () => {
  const payload = await withClient(async (client) => {
    await client.query("begin");
    try {
      const exam = (await client.query(
        `select e.id from public.examinations e
         join public.participants p on p.id = e.participant_id
         join public.event_stations s on s.id = e.station_id
         where p.participant_no = 'K3-07' and s.code = 'umum' and p.event_id = $1`,
        [ids.event],
      )).rows[0];
      await client.query(
        `insert into public.general_results (examination_id, complaint, physical_findings, section_choices)
         values ($1, 'Sakit kepala', 'Tidak ada kelainan', '{"keluhan":"abnormal","fisik":"normal"}'::jsonb)
         on conflict (examination_id) do update set
           complaint = excluded.complaint,
           physical_findings = excluded.physical_findings,
           section_choices = excluded.section_choices`,
        [exam.id],
      );
      const row = await client.query("select private.station_exam_payload($1) as payload", [exam.id]);
      return row.rows[0].payload;
    } finally {
      await client.query("rollback");
    }
  });
  assert(payload.general.section_choices.keluhan === "abnormal", JSON.stringify(payload.general));
  assert(payload.general.section_choices.fisik === "normal", JSON.stringify(payload.general.section_choices));
  assert(payload.general.complaint === "Sakit kepala", payload.general.complaint);
});

await check("verifier bootstrap counts signed posts and lists unsigned finished ones", async () => {
  const boot = await asRole("authenticated", verifikator, (client) => client.query(
    "select public.event_bootstrap($1) as payload",
    [ids.event],
  ));
  const payload = boot.rows[0].payload;
  assert(payload.dashboard.by_station.every((row) => Number.isInteger(row.disahkan)), JSON.stringify(payload.dashboard.by_station[0]));
  assert(Number.isInteger(payload.dashboard.verified_all), String(payload.dashboard.verified_all));
  assert(payload.dashboard.verified_all === payload.dashboard.ready_to_print, "full verification is the print-ready count");
  assert(Array.isArray(payload.awaiting_verification), "queue missing");
  assert(payload.awaiting_verification.every((row) => row.participant_id && row.station && row.full_name), "queue row incomplete");
  const hidden = await asRole("authenticated", umum, (client) => client.query(
    "select public.event_bootstrap($1) as payload",
    [ids.event],
  ));
  assert(hidden.rows[0].payload.awaiting_verification.length === 0, "petugas must not get the verifier queue");
  const adminBoot = await asRole("authenticated", admin, (client) => client.query(
    "select public.event_bootstrap($1) as payload",
    [ids.event],
  ));
  const adminDash = adminBoot.rows[0].payload.dashboard;
  const verifierDash = payload.dashboard;
  assert(verifierDash.verified_all === adminDash.verified_all, `${verifierDash.verified_all} vs ${adminDash.verified_all}`);
  assert(verifierDash.ready_to_print === adminDash.ready_to_print, "print-ready count differs");
  const signed = (rows) => rows.map((row) => `${row.code}:${row.disahkan}`).join(",");
  assert(signed(verifierDash.by_station) === signed(adminDash.by_station), signed(verifierDash.by_station));
});

await check("caries findings count despite tooth status, and dmft is not the permanent mean", async () => {
  const scored = await withClient(async (client) => {
    await client.query("begin");
    try {
      const exam = (await client.query(
        `select e.id from public.examinations e
         join public.participants p on p.id = e.participant_id
         join public.event_stations s on s.id = e.station_id
         where p.participant_no = 'K6-01' and s.code = 'gigi' and p.event_id = $1`,
        [ids.event],
      )).rows[0];
      await client.query("alter table public.dental_findings disable trigger dental_finding_presence");
      await client.query("alter table public.dental_tooth_status disable trigger dental_tooth_presence");
      await client.query("update public.examinations set status = 'selesai' where id = $1", [exam.id]);
      await client.query("delete from public.dental_findings where examination_id = $1", [exam.id]);
      await client.query("delete from public.dental_tooth_status where examination_id = $1", [exam.id]);
      await client.query(
        `insert into public.dental_tooth_status (examination_id, fdi, presence) values
           ($1, 16, 'belum_erupsi'),
           ($1, 54, 'hilang_fisiologis'),
           ($1, 11, 'hilang_lain')`,
        [exam.id],
      );
      await client.query(
        `insert into public.dental_findings (examination_id, finding_code, location_type, fdi, filling_has_caries) values
           ($1, 'karies', 'gigi', 16, null),
           ($1, 'sisa_akar', 'gigi', 54, null),
           ($1, 'tambalan', 'gigi', 11, false)`,
        [exam.id],
      );
      await client.query(
        `insert into public.dental_exam_meta (examination_id, protocol_complete)
         values ($1, true)
         on conflict (examination_id) do update set protocol_complete = true`,
        [exam.id],
      );
      const row = await client.query("select * from public.compute_dental_index($1, true)", [exam.id]);
      return row.rows[0];
    } finally {
      await client.query("rollback");
    }
  });
  assert(scored.index_status === "lengkap", JSON.stringify(scored));
  assert(scored.perm_d === 1 && scored.perm_f === 1 && scored.perm_total === 2, JSON.stringify(scored));
  assert(scored.dmft_d === 1 && scored.dmft_total === 1, JSON.stringify(scored));
  const compared = await withClient(async (client) => {
    const summary = (await client.query("select private.dental_index_summary($1, false) as index", [ids.event])).rows[0].index;
    const direct = (await client.query(
      `select
         round((avg(dmft_total) filter (where primary_tooth))::numeric, 2) as mean_dmft,
         count(*) filter (where primary_tooth)::int as n_dmft,
         round((avg(perm_total) filter (where permanent_tooth))::numeric, 2) as mean_dmft_permanent,
         count(*) filter (where permanent_tooth)::int as n_dmft_permanent
       from (
         select m.dmft_total, m.perm_total,
           exists (select 1 from public.dental_tooth_status t where t.examination_id = e.id and t.fdi >= 51)
             or exists (select 1 from public.dental_findings f where f.examination_id = e.id and f.fdi >= 51) as primary_tooth,
           exists (select 1 from public.dental_tooth_status t where t.examination_id = e.id and t.fdi < 51)
             or exists (select 1 from public.dental_findings f where f.examination_id = e.id and f.fdi < 51) as permanent_tooth
         from public.dental_exam_meta m
         join public.examinations e on e.id = m.examination_id
         where e.event_id = $1 and m.index_status = 'lengkap'
       ) rows`,
      [ids.event],
    )).rows[0];
    return { summary, direct };
  });
  assert(Number(compared.summary.mean_dmft) === Number(compared.direct.mean_dmft), JSON.stringify(compared));
  assert(compared.summary.n_dmft === compared.direct.n_dmft, JSON.stringify(compared));
  assert(Number(compared.summary.mean_dmft_permanent) === Number(compared.direct.mean_dmft_permanent), JSON.stringify(compared));
  assert(compared.summary.n_dmft_permanent === compared.direct.n_dmft_permanent, JSON.stringify(compared));
});

await check("event list and print bundle are one call each", async () => {
  const clerk = await asRole("authenticated", umum, (client) => client.query("select public.list_my_events() as payload"));
  const clerkPayload = clerk.rows[0].payload;
  assert(clerkPayload.is_admin === false, JSON.stringify(clerkPayload));
  assert(clerkPayload.events.some((row) => row.id === ids.event && row.name), JSON.stringify(clerkPayload.events[0]));
  const owner = await asRole("authenticated", admin, (client) => client.query("select public.list_my_events() as payload"));
  assert(owner.rows[0].payload.is_admin === true, JSON.stringify(owner.rows[0].payload));
  const none = await asRole("authenticated", outsider, (client) => client.query("select public.list_my_events() as payload"));
  assert(none.rows[0].payload.is_admin === false && none.rows[0].payload.events.length === 0, JSON.stringify(none.rows[0].payload));
  await expectError(
    () => asRole("authenticated", gigi, (client) => client.query("select public.event_print_bundle($1)", [ids.event])),
    "42501",
  );
  const printed = await asRole("authenticated", verifikator, (client) => client.query("select public.event_print_bundle($1) as payload", [ids.event]));
  const bundle = printed.rows[0].payload;
  assert(bundle.event.school_name === "SDN 02 Tanjungpinang Kota", JSON.stringify(bundle.event));
  const student = bundle.students.find((row) => row.participant_no === "K6-01");
  assert(student && student.exams.some((exam) => exam.code === "gigi" && exam.meta), JSON.stringify(student?.exams?.[0]));
  const official = await asRole("authenticated", cetak, (client) => client.query("select public.event_print_bundle($1) as payload", [ids.event]));
  assert(official.rows[0].payload.students.length === bundle.students.length, "print clerk sees the same roster");
});

await check("print bundle returns no unverified clinical rows to the print clerk", async () => {
  const clinicalRows = (verified) => `
    (select count(*)::int from public.general_results g
      join public.examinations e on e.id = g.examination_id
      where e.event_id = $1 and (e.verified_at is not null) = ${verified})
    + (select count(*)::int from public.dental_tooth_status t
      join public.examinations e on e.id = t.examination_id
      where e.event_id = $1 and (e.verified_at is not null) = ${verified})
    + (select count(*)::int from public.dental_findings f
      join public.examinations e on e.id = f.examination_id
      where e.event_id = $1 and (e.verified_at is not null) = ${verified})
    + (select count(*)::int from public.dental_exam_meta m
      join public.examinations e on e.id = m.examination_id
      where e.event_id = $1 and (e.verified_at is not null) = ${verified})
    + (select count(*)::int from public.ent_results r
      join public.examinations e on e.id = r.examination_id
      where e.event_id = $1 and (e.verified_at is not null) = ${verified})
    + (select count(*)::int from public.ent_findings f
      join public.examinations e on e.id = f.examination_id
      where e.event_id = $1 and (e.verified_at is not null) = ${verified})
    + (select count(*)::int from public.eye_results r
      join public.examinations e on e.id = r.examination_id
      where e.event_id = $1 and (e.verified_at is not null) = ${verified})
    + (select count(*)::int from public.eye_findings f
      join public.examinations e on e.id = f.examination_id
      where e.event_id = $1 and (e.verified_at is not null) = ${verified})
  `;
  const stored = await withClient(async (client) => {
    const row = await client.query(
      `select ${clinicalRows(false)} as unverified, ${clinicalRows(true)} as verified,
              (select count(*)::int from public.examinations where event_id = $1 and verified_at is null) as unverified_exams`,
      [ids.event],
    );
    return row.rows[0];
  });
  assert(stored.unverified > 0, "seed has no unverified clinical rows to protect");
  assert(stored.verified > 0, "seed has no verified clinical rows");
  const bundleCount = `
    select coalesce(sum(
      (case when jsonb_typeof(exam->'general') = 'object' then 1 else 0 end)
      + (case when jsonb_typeof(exam->'teeth') = 'array' then jsonb_array_length(exam->'teeth') else 0 end)
      + (case when jsonb_typeof(exam->'dental_findings') = 'array' then jsonb_array_length(exam->'dental_findings') else 0 end)
      + (case when jsonb_typeof(exam->'meta') = 'object' then 1 else 0 end)
      + (case when jsonb_typeof(exam->'ent') = 'object' then 1 else 0 end)
      + (case when jsonb_typeof(exam->'ent_findings') = 'array' then jsonb_array_length(exam->'ent_findings') else 0 end)
      + (case when jsonb_typeof(exam->'eye') = 'object' then 1 else 0 end)
      + (case when jsonb_typeof(exam->'eye_findings') = 'array' then jsonb_array_length(exam->'eye_findings') else 0 end)
    ), 0)::int as n,
    count(*) filter (where exam->>'verified_at' is null)::int as exams
    from jsonb_array_elements(public.event_print_bundle($1)->'students') student,
         jsonb_array_elements(student->'exams') exam
    where ($2::boolean is false) = (exam->>'verified_at' is null)
  `;
  const clerk = await asRole("authenticated", cetak, (client) => client.query(bundleCount, [ids.event, false]));
  assert(clerk.rows[0].n === 0, `print clerk received ${clerk.rows[0].n} unverified clinical rows`);
  assert(clerk.rows[0].exams === stored.unverified_exams, "print clerk lost examination status rows RLS still allows");
  const clerkVerified = await asRole("authenticated", cetak, (client) => client.query(bundleCount, [ids.event, true]));
  assert(clerkVerified.rows[0].n === stored.verified, `print clerk verified clinical ${clerkVerified.rows[0].n} vs ${stored.verified}`);
  const direct = await asRole("authenticated", cetak, (client) => client.query(
    `select ${clinicalRows(false)} as n`,
    [ids.event],
  ));
  assert(direct.rows[0].n === 0, `print clerk direct select still sees ${direct.rows[0].n} unverified clinical rows`);
  for (const userId of [admin, verifikator]) {
    const full = await asRole("authenticated", userId, (client) => client.query(bundleCount, [ids.event, false]));
    assert(full.rows[0].n === stored.unverified, `role ${userId} unverified clinical ${full.rows[0].n} vs ${stored.unverified}`);
  }
  await expectError(
    () => asRole("authenticated", gigi, (client) => client.query("select public.event_print_bundle($1)", [ids.event])),
    "42501",
  );
});

await check("anon cannot call the dashboard", async () => {
  await expectError(
    () => asRole("anon", null, (client) => client.query("select public.dashboard_aggregate($1::uuid)", [ids.event])),
    "42501",
  );
});

await check("authenticated user without a membership sees no students", async () => {
  const count = await asRole("authenticated", outsider, async (client) => {
    const rows = await client.query("select * from public.participants");
    return rows.rowCount;
  });
  assert(count === 0, `expected 0, got ${count}`);
});

await check("roles are isolated by event and station", async () => {
  const gigiDental = await asRole("authenticated", gigi, async (client) => {
    const dental = await client.query("select count(*)::int as n from public.dental_findings");
    const ent = await client.query("select count(*)::int as n from public.ent_findings");
    const otherEvent = await client.query("select count(*)::int as n from public.participants where event_id = $1", [ids.event2]);
    return { dental: dental.rows[0].n, ent: ent.rows[0].n, otherEvent: otherEvent.rows[0].n };
  });
  assert(gigiDental.dental > 0, "dental officer should see dental findings");
  assert(gigiDental.ent === 0, "dental officer should not see ENT findings");
  assert(gigiDental.otherEvent === 0, "dental officer should not see the other event");

  const registrasiDental = await asRole("authenticated", registrasi, async (client) => {
    const dental = await client.query("select count(*)::int as n from public.dental_findings");
    const people = await client.query("select count(*)::int as n from public.participants");
    return { dental: dental.rows[0].n, people: people.rows[0].n };
  });
  assert(registrasiDental.dental === 0, "registration must not read dental findings");
  assert(registrasiDental.people === 150, `registration should see 150 students, got ${registrasiDental.people}`);

  const coordinator = await asRole("authenticated", koordinator, async (client) => {
    const people = await client.query("select count(*)::int as n from public.participants");
    return people.rows[0].n;
  });
  assert(coordinator === 0, "coordinator must not read names");

  const cross = await asRole("authenticated", admin, async (client) => {
    const rows = await client.query("select count(*)::int as n from public.participants where event_id = $1", [ids.event2]);
    return rows.rows[0].n;
  });
  assert(cross === 0, "event admin must not see another event");

  const fromOther = await asRole("authenticated", petugas2, async (client) => {
    const rows = await client.query("select count(*)::int as n from public.participants where event_id = $1", [ids.event]);
    return rows.rows[0].n;
  });
  assert(fromOther === 0, "other-event officer must not see SDN students");
});

await check("direct clinical writes are denied and RPC enforces the station", async () => {
  await expectError(
    () =>
      asRole("authenticated", gigi, (client) =>
        client.query(
          `insert into public.dental_findings (examination_id, finding_code, location_type, fdi)
           values ($1, 'karies', 'gigi', 11)`,
          [ids.k601gigi.id],
        ),
      ),
    "42501",
  );
  await expectError(
    () =>
      asRole("authenticated", gigi, (client) =>
        client.query("select public.save_general($1,$2,$3,$4,$5,$6,$7,$8)", [
          ids.k101umum.id,
          ids.k101umum.version,
          randomUUID(),
          30,
          130,
          "keluhan",
          null,
          null,
        ]),
      ),
    "42501",
    "forbidden",
  );
  await expectError(
    () =>
      asRole("authenticated", verifikator, (client) =>
        client.query("select public.save_dental_finding($1,$2,$3,$4::jsonb)", [
          ids.k601gigi.id,
          ids.k601gigi.version,
          randomUUID(),
          JSON.stringify({ code: "fraktur", location: "gigi", fdi: 11 }),
        ]),
      ),
    "42501",
  );
});

await check("self role change is rejected", async () => {
  await expectError(
    () =>
      asRole("authenticated", admin, (client) =>
        client.query("select public.add_membership($1,$2,'verifikator',null,'Admin Sintetik')", [ids.event, admin]),
      ),
    "42501",
    "self_membership_forbidden",
  );
  await expectError(
    () =>
      asRole("authenticated", admin, (client) =>
        client.query("update public.event_memberships set role = 'verifikator' where user_id = $1", [admin]),
      ),
    "42501",
  );
  await expectError(
    () =>
      asRole("authenticated", gigi, (client) =>
        client.query("select public.add_membership($1,$2,'admin',null,'Siapa')", [ids.event, outsider]),
      ),
    "42501",
  );
});

await check("showcase dmft matches the clinical scenario", async () => {
  const row = await withClient(async (client) => {
    const result = await client.query(
      `select m.index_status, m.dmft_d, m.dmft_m, m.dmft_f, m.dmft_total, m.perm_d, m.perm_m, m.perm_f, m.perm_total
       from public.dental_exam_meta m
       join public.examinations e on e.id = m.examination_id
       join public.participants p on p.id = e.participant_id
       where p.participant_no = 'K2-01'`,
    );
    return result.rows[0];
  });
  assert(row.index_status === "lengkap", JSON.stringify(row));
  assert(Number(row.dmft_d) === 2 && Number(row.dmft_m) === 1 && Number(row.dmft_f) === 0 && Number(row.dmft_total) === 3, JSON.stringify(row));
  assert(Number(row.perm_d) === 2 && Number(row.perm_m) === 0 && Number(row.perm_f) === 1 && Number(row.perm_total) === 3, JSON.stringify(row));
});

await check("partial and unexamined charts are not definitive indexes", async () => {
  const partial = await withClient(async (client) => {
    const result = await client.query(
      `select m.index_status, m.dmft_total
       from public.dental_exam_meta m
       join public.examinations e on e.id = m.examination_id
       join public.participants p on p.id = e.participant_id
       where p.participant_no = 'K1-04'`,
    );
    return result.rows[0];
  });
  assert(partial.index_status === "parsial" && partial.dmft_total == null, JSON.stringify(partial));
  const untouched = await withClient(async (client) => {
    const result = await client.query(
      `select e.status, e.outcome
       from public.examinations e
       join public.participants p on p.id = e.participant_id
       where p.participant_no = 'K1-01'`,
    );
    return result.rows;
  });
  assert(untouched.length === 4, "four station rows");
  assert(untouched.every((row) => row.status === "belum_diperiksa" && row.outcome === "belum_dinilai"), JSON.stringify(untouched));
});

await check("root remnant counts as decayed and physiological loss does not count as missing", async () => {
  const result = await asRole("authenticated", gigi, async (client) => {
    const saved = await client.query("select public.save_dental_finding($1,$2,$3,$4::jsonb) as result", [
      ids.k601gigi.id,
      ids.k601gigi.version,
      randomUUID(),
      JSON.stringify({ code: "sisa_akar", location: "gigi", fdi: 17 }),
    ]);
    await client.query("select public.save_tooth_status($1,$2,$3,$4,$5)", [
      ids.k601gigi.id,
      saved.rows[0].result.version,
      randomUUID(),
      55,
      "hilang_fisiologis",
    ]);
    const index = await client.query(
      `select dmft_m, perm_d, perm_total, index_status from public.dental_exam_meta where examination_id = $1`,
      [ids.k601gigi.id],
    );
    return index.rows[0];
  });
  assert(result.index_status === "lengkap", JSON.stringify(result));
  assert(Number(result.perm_d) === 1, JSON.stringify(result));
  assert(Number(result.dmft_m) === 0, JSON.stringify(result));
});

await check("conflicting tooth status, duplicate finding, bad visus, and bad hearing are rejected", async () => {
  await expectError(
    () =>
      asRole("authenticated", gigi, (client) =>
        client.query("select public.save_dental_finding($1,$2,$3,$4::jsonb)", [
          ids.k201gigi.id,
          ids.k201gigi.version,
          randomUUID(),
          JSON.stringify({ code: "karies", location: "gigi", fdi: 21 }),
        ]),
      ),
    "23514",
    "tooth_status_conflict",
  );
  await expectError(
    () =>
      asRole("authenticated", gigi, (client) =>
        client.query("select public.save_dental_finding($1,$2,$3,$4::jsonb)", [
          ids.k201gigi.id,
          ids.k201gigi.version,
          randomUUID(),
          JSON.stringify({ code: "karies", location: "gigi", fdi: 16 }),
        ]),
      ),
    "23505",
  );
  await expectError(
    () =>
      asRole("authenticated", ids.users["petugas-mata@si-rikkes.invalid"], async (client) => {
        const exam = await client.query(
          `select e.id, e.version from public.examinations e
           join public.participants p on p.id = e.participant_id
           join public.event_stations s on s.id = e.station_id
           where p.participant_no = 'K6-01' and s.code = 'mata'`,
        );
        await client.query("select public.upsert_eye($1,$2,$3,$4::jsonb)", [
          exam.rows[0].id,
          exam.rows[0].version,
          randomUUID(),
          JSON.stringify({ visus_od: "bagus", visus_os: "6/6", refraction_performed: false }),
        ]);
      }),
    "23514",
  );
  await expectError(
    () =>
      asRole("authenticated", ids.users["petugas-tht@si-rikkes.invalid"], async (client) => {
        const exam = await client.query(
          `select e.id, e.version from public.examinations e
           join public.participants p on p.id = e.participant_id
           join public.event_stations s on s.id = e.station_id
           where p.participant_no = 'K4-01' and s.code = 'tht'`,
        );
        await client.query("select public.upsert_ent($1,$2,$3,$4::jsonb)", [
          exam.rows[0].id,
          exam.rows[0].version,
          randomUUID(),
          JSON.stringify({ hearing_performed: false, hearing_impression: "normal", findings: [] }),
        ]);
      }),
    "23514",
  );
});

await check("idempotent retry does not duplicate a finding and a stale version conflicts", async () => {
  const mutation = randomUUID();
  const outcome = await asRole("authenticated", gigi, async (client) => {
    const first = await client.query("select public.save_dental_finding($1,$2,$3,$4::jsonb) as result", [
      ids.k201gigi.id,
      ids.k201gigi.version,
      mutation,
      JSON.stringify({ code: "fraktur", location: "gigi", fdi: 11 }),
    ]);
    const second = await client.query("select public.save_dental_finding($1,$2,$3,$4::jsonb) as result", [
      ids.k201gigi.id,
      ids.k201gigi.version,
      mutation,
      JSON.stringify({ code: "fraktur", location: "gigi", fdi: 11 }),
    ]);
    const count = await client.query(
      `select count(*)::int as n from public.dental_findings
       where examination_id = $1 and finding_code = 'fraktur' and fdi = 11`,
      [ids.k201gigi.id],
    );
    return { first: first.rows[0].result, second: second.rows[0].result, count: count.rows[0].n };
  });
  assert(outcome.first.idempotent === false, JSON.stringify(outcome.first));
  assert(outcome.second.idempotent === true, JSON.stringify(outcome.second));
  assert(outcome.first.version === outcome.second.version, "retry must keep the same version");
  assert(outcome.count === 1, `expected 1 fraktur, got ${outcome.count}`);
});

await check("stale version is rejected after a real save", async () => {
  await asRole("authenticated", gigi, async (client) => {
    const saved = await client.query("select public.save_dental_finding($1,$2,$3,$4::jsonb) as result", [
      ids.k201gigi.id,
      ids.k201gigi.version,
      randomUUID(),
      JSON.stringify({ code: "fraktur", location: "gigi", fdi: 12 }),
    ]);
    assert(saved.rows[0].result.version === ids.k201gigi.version + 1, JSON.stringify(saved.rows[0].result));
    await expectError(
      () =>
        client.query("select public.save_dental_finding($1,$2,$3,$4::jsonb)", [
          ids.k201gigi.id,
          ids.k201gigi.version,
          randomUUID(),
          JSON.stringify({ code: "fraktur", location: "gigi", fdi: 13 }),
        ]),
      "40001",
    );
  });
});

await check("deleting one finding keeps the others and explicit normal does not erase caries", async () => {
  await asRole("authenticated", gigi, async (client) => {
    const before = await client.query(
      `select id, finding_code from public.dental_findings where examination_id = $1 and fdi = 16 order by finding_code`,
      [ids.k201gigi.id],
    );
    const plak = before.rows.find((row) => row.finding_code === "plak");
    assert(plak, "plak on 16 should exist");
    const removed = await client.query("select public.delete_dental_finding($1,$2,$3) as result", [
      plak.id,
      ids.k201gigi.version,
      randomUUID(),
    ]);
    const after = await client.query(
      `select finding_code from public.dental_findings where examination_id = $1 and fdi = 16`,
      [ids.k201gigi.id],
    );
    assert(after.rows.some((row) => row.finding_code === "karies"), "karies must remain");
    assert(!after.rows.some((row) => row.finding_code === "plak"), "plak must be gone");
    const marked = await client.query("select public.record_explicit_normal($1,$2,$3,$4::int[]) as result", [
      ids.k201gigi.id,
      removed.rows[0].result.version,
      randomUUID(),
      [16, 12],
    ]);
    assert(marked.rows[0].result.ok === true, JSON.stringify(marked.rows[0].result));
    const still = await client.query(
      `select count(*)::int as n from public.dental_findings
       where examination_id = $1 and finding_code = 'karies' and fdi = 16`,
      [ids.k201gigi.id],
    );
    assert(still.rows[0].n === 1, "explicit normal removed a finding");
    const tooth = await client.query(
      `select presence from public.dental_tooth_status where examination_id = $1 and fdi = 12`,
      [ids.k201gigi.id],
    );
    assert(tooth.rows[0].presence === "ada", JSON.stringify(tooth.rows));
  });
});

await check("a clinical edit clears verification and impossible measurements are rejected", async () => {
  const verified = await asRole("authenticated", gigi, async (client) => {
    await client.query("select public.set_oral_hygiene($1,$2,$3,$4)", [
      ids.k601gigi.id,
      ids.k601gigi.version,
      randomUUID(),
      "baik",
    ]);
    const row = await client.query("select verified_at from public.examinations where id = $1", [ids.k601gigi.id]);
    return row.rows[0].verified_at;
  });
  assert(verified == null, "verification should clear after an edit");
  await expectError(
    () =>
      asRole("authenticated", umum, (client) =>
        client.query("select public.save_general($1,$2,$3,$4,$5,$6,$7,$8)", [
          ids.k101umum.id,
          ids.k101umum.version,
          randomUUID(),
          0,
          140,
          "keluhan",
          null,
          null,
        ]),
      ),
    "23514",
  );
});

await check("saving umum does not change dental findings", async () => {
  const result = await asRole("authenticated", umum, async (client) => {
    await client.query("reset role");
    const before = await client.query(
      `select count(*)::int as n from public.dental_findings f
       join public.examinations e on e.id = f.examination_id
       join public.participants p on p.id = e.participant_id
       where p.participant_no = 'K2-01'`,
    );
    await client.query("select set_config('request.jwt.claim.sub', $1, true)", [umum]);
    await client.query("set local role authenticated");
    const exam = await client.query(
      `select e.id, e.version from public.examinations e
       join public.participants p on p.id = e.participant_id
       join public.event_stations s on s.id = e.station_id
       where p.participant_no = 'K2-01' and s.code = 'umum'`,
    );
    await client.query("select public.save_general($1,$2,$3,$4,$5,$6,$7,$8)", [
      exam.rows[0].id,
      exam.rows[0].version,
      randomUUID(),
      28.4,
      124,
      "Sakit gigi sejak kemarin",
      "Kesadaran baik",
      null,
    ]);
    await client.query("reset role");
    const after = await client.query(
      `select count(*)::int as n from public.dental_findings f
       join public.examinations e on e.id = f.examination_id
       join public.participants p on p.id = e.participant_id
       where p.participant_no = 'K2-01'`,
    );
    const complaint = await client.query(
      `select complaint from public.general_results g
       join public.examinations e on e.id = g.examination_id
       where e.id = $1`,
      [exam.rows[0].id],
    );
    return { before: before.rows[0].n, after: after.rows[0].n, complaint: complaint.rows[0].complaint };
  });
  assert(result.before === result.after, `dental findings changed from ${result.before} to ${result.after}`);
  assert(result.complaint === "Sakit gigi sejak kemarin", result.complaint);
});

await check("dashboard counts and name lists follow the role", async () => {
  const dash = await asRole("authenticated", koordinator, async (client) => {
    const result = await client.query("select public.dashboard_aggregate($1::uuid) as result", [ids.event]);
    return result.rows[0].result;
  });
  assert(dash.registered === 150, JSON.stringify(dash.registered));
  assert(dash.incomplete > 0 && dash.complete_all > 0, JSON.stringify(dash));
  assert(dash.ready_to_print > 0, "expected some approved reports");
  assert(!JSON.stringify(dash).includes("Siswa Sintetik"), "aggregate payload contains a name");
  const karies = dash.findings.find((row) => row.station === "gigi" && row.code === "karies");
  assert(karies && karies.denominator >= karies.numerator && karies.denominator > 0, JSON.stringify(karies));
  assert(!dash.findings.some((row) => row.code === "maloklusi"), "sextant-only maloklusi must not be counted");
  await expectError(
    () => asRole("authenticated", koordinator, (client) => client.query("select * from public.incomplete_participants($1::uuid)", [ids.event])),
    "42501",
  );
  const missingForGigi = await asRole("authenticated", gigi, async (client) => {
    const rows = await client.query("select participant_no, missing_stations from public.incomplete_participants($1::uuid)", [ids.event]);
    return rows.rows;
  });
  const k102 = missingForGigi.find((row) => row.participant_no === "K1-02");
  assert(k102, "K1-02 should be missing dental");
  assert(k102.missing_stations.length === 1 && k102.missing_stations[0] === "gigi", JSON.stringify(k102));
  const missingForUmum = await asRole("authenticated", umum, async (client) => {
    const rows = await client.query(
      "select participant_no from public.incomplete_participants($1::uuid) where participant_no = 'K1-02'",
      [ids.event],
    );
    return rows.rowCount;
  });
  assert(missingForUmum === 0, "general station is already finished for K1-02");
});

await check("a stored sextant finding does not change the progress count or the index", async () => {
  const examId = await withClient(async (client) => {
    const exam = await client.query(
      `select e.id from public.examinations e
       join public.participants p on p.id = e.participant_id
       join public.event_stations s on s.id = e.station_id
       where p.participant_no = 'K3-01' and s.code = 'gigi'`,
    );
    const id = exam.rows[0].id;
    await client.query(
      `insert into public.dental_findings (examination_id, finding_code, location_type, sextant)
       values ($1, 'kalkulus', 'sextant', 'S5')`,
      [id],
    );
    return id;
  });
  try {
    const result = await withClient(async (client) => {
      const beforeIndex = await client.query("select index_status from public.dental_exam_meta where examination_id = $1", [examId]);
      await client.query("update public.dental_exam_meta set index_note = index_note where examination_id = $1", [examId]);
      const afterIndex = await client.query("select index_status from public.dental_exam_meta where examination_id = $1", [examId]);
      const toothOnly = await client.query(
        `select count(distinct e.participant_id)::int as n
         from public.dental_findings f
         join public.examinations e on e.id = f.examination_id
         where e.event_id = $1 and e.status = 'selesai' and f.finding_code = 'kalkulus' and f.location_type <> 'sextant'`,
        [ids.event],
      );
      const stored = await client.query(
        "select count(*)::int as n from public.dental_findings where examination_id = $1 and location_type = 'sextant'",
        [examId],
      );
      return {
        stored: stored.rows[0].n,
        toothOnly: toothOnly.rows[0].n,
        indexBefore: beforeIndex.rows[0].index_status,
        indexAfter: afterIndex.rows[0].index_status,
      };
    });
    const dash = await asRole("authenticated", koordinator, (client) => client.query("select public.dashboard_aggregate($1::uuid) as result", [ids.event]));
    const kalkulus = dash.rows[0].result.findings.find((row) => row.station === "gigi" && row.code === "kalkulus");
    assert(result.stored === 1, "sextant row should remain stored");
    assert((kalkulus ? kalkulus.numerator : 0) === result.toothOnly, JSON.stringify({ ...result, numerator: kalkulus?.numerator }));
    assert(result.indexBefore === result.indexAfter && result.indexAfter === "lengkap", JSON.stringify(result));
  } finally {
    await withClient((client) => client.query("delete from public.dental_findings where examination_id = $1 and location_type = 'sextant'", [examId]));
  }
});

await check("print and export are role gated", async () => {
  const printed = await asRole("authenticated", cetak, async (client) => {
    const result = await client.query("select public.record_print($1,$2) as result", [ids.event, ids.k601]);
    return result.rows[0].result;
  });
  assert(printed.status === "reprinted", JSON.stringify(printed));
  await expectError(
    () => asRole("authenticated", cetak, (client) => client.query("select public.record_print($1,$2)", [ids.event, ids.k101])),
    "42501",
    "not_approved",
  );
  await expectError(
    () => asRole("authenticated", gigi, (client) => client.query("select public.record_print($1,$2)", [ids.event, ids.k601])),
    "42501",
  );
  const batch = await withClient(async (client) => {
    await client.query("begin");
    try {
      await client.query("select set_config('request.jwt.claim.sub', $1, true)", [cetak]);
      await client.query("select set_config('request.jwt.claim.role', 'authenticated', true)");
      const beforeJobs = (await client.query("select count(*)::int as n from public.report_print_jobs where event_id = $1", [ids.event])).rows[0].n;
      const beforeAudit = (await client.query(
        "select count(*)::int as n from public.audit_events where event_id = $1 and object_type = 'report_print_jobs' and action = 'INSERT'",
        [ids.event],
      )).rows[0].n;
      const mutation = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
      const once = (await client.query(
        "select public.record_prints($1, $2::uuid[], $3::uuid) as result",
        [ids.event, [ids.k601, ids.k601], mutation],
      )).rows[0].result;
      const jobs = (await client.query("select count(*)::int as n from public.report_print_jobs where event_id = $1", [ids.event])).rows[0].n;
      const audit = (await client.query(
        "select count(*)::int as n from public.audit_events where event_id = $1 and object_type = 'report_print_jobs' and action = 'INSERT'",
        [ids.event],
      )).rows[0].n;
      const again = (await client.query(
        "select public.record_prints($1, $2::uuid[], $3::uuid) as result",
        [ids.event, [ids.k601], mutation],
      )).rows[0].result;
      const jobsAfter = (await client.query("select count(*)::int as n from public.report_print_jobs where event_id = $1", [ids.event])).rows[0].n;
      return { beforeJobs, beforeAudit, once, jobs, audit, again, jobsAfter };
    } finally {
      await client.query("rollback");
    }
  });
  assert(batch.once.ok === true && batch.once.idempotent === false && batch.once.count === 1, JSON.stringify(batch.once));
  assert(batch.jobs === batch.beforeJobs + 1, "batch did not record exactly one student");
  assert(batch.audit === batch.beforeAudit + 1, "each recorded student needs an audit row");
  assert(batch.again.idempotent === true && batch.jobsAfter === batch.jobs, JSON.stringify(batch.again));
  const jobsBeforeReject = await withClient(async (client) => (
    await client.query("select count(*)::int as n from public.report_print_jobs where event_id = $1", [ids.event])
  ).rows[0].n);
  await expectError(
    () => asRole("authenticated", cetak, (client) => client.query(
      "select public.record_prints($1, $2::uuid[], $3::uuid)",
      [ids.event, [ids.k601, ids.k101], "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"],
    )),
    "42501",
    "not_approved",
  );
  const jobsAfterReject = await withClient(async (client) => (
    await client.query("select count(*)::int as n from public.report_print_jobs where event_id = $1", [ids.event])
  ).rows[0].n);
  assert(jobsAfterReject === jobsBeforeReject, "a refused batch must not keep any new print row");
  await expectError(
    () => asRole("authenticated", gigi, (client) => client.query(
      "select public.record_prints($1, $2::uuid[], $3::uuid)",
      [ids.event, [ids.k601], "cccccccc-cccc-4ccc-8ccc-cccccccccccc"],
    )),
    "42501",
  );
  const unverified = await asRole("authenticated", cetak, async (client) => {
    const rows = await client.query(
      `select count(*)::int as n
       from public.dental_findings f
       join public.examinations e on e.id = f.examination_id
       where e.verified_at is null`,
    );
    return rows.rows[0].n;
  });
  assert(unverified === 0, `print officer saw ${unverified} unverified findings`);
  await expectError(
    () => asRole("authenticated", koordinator, (client) => client.query("select public.record_export($1,'individual')", [ids.event])),
    "42501",
  );
  const exportId = await asRole("authenticated", koordinator, async (client) => {
    const result = await client.query("select public.record_export($1,'aggregate') as id", [ids.event]);
    return result.rows[0].id;
  });
  assert(exportId, "aggregate export was not recorded");
});

await check("import rejects duplicates and stores a QR without the name", async () => {
  const rejected = await asRole("authenticated", admin, async (client) => {
    const result = await client.query("select public.commit_participant_import($1,$2::jsonb) as result", [
      ids.event,
      JSON.stringify([{ line: 2, full_name: "Siswa Sintetik K1-01", class_name: "1", participant_no: "K1-01", group_code: "A", sex: "L" }]),
    ]);
    return result.rows[0].result;
  });
  assert(rejected.ok === false, JSON.stringify(rejected));
  const created = await asRole("authenticated", admin, async (client) => {
    const result = await client.query("select public.commit_participant_import($1,$2::jsonb) as result", [
      ids.event,
      JSON.stringify([{ line: 2, full_name: "Siswa Tambahan Uji", class_name: "1", participant_no: "Z9-01", group_code: "A", sex: "P", birth_date: "2018-05-05" }]),
    ]);
    const row = await client.query("select full_name, qr_token from public.participants where participant_no = 'Z9-01'");
    return { result: result.rows[0].result, row: row.rows[0] };
  });
  assert(created.result.ok === true, JSON.stringify(created.result));
  assert(/^[0-9a-f]{32}$/.test(created.row.qr_token), created.row.qr_token);
  assert(!created.row.qr_token.includes("siswa"), created.row.qr_token);
  await expectError(
    () =>
      asRole("authenticated", registrasi, (client) =>
        client.query("select public.commit_participant_import($1,$2::jsonb)", [ids.event, "[]"]),
      ),
    "42501",
  );
});

await check("cohort size, groups, and QR shape", async () => {
  const summary = await withClient(async (client) => {
    const people = await client.query(
      `select count(*)::int as n from public.participants p
       join public.events e on e.id = p.event_id
       where e.school_name = 'SDN 02 Tanjungpinang Kota'`,
    );
    const exams = await client.query(
      `select count(*)::int as n from public.examinations e
       join public.events ev on ev.id = e.event_id
       where ev.school_name = 'SDN 02 Tanjungpinang Kota'`,
    );
    const groups = await client.query(
      `select g.code, count(*)::int as n
       from public.participants p
       join public.event_groups g on g.id = p.group_id
       where p.event_id = $1
       group by g.code order by g.code`,
      [ids.event],
    );
    const qr = await client.query(
      `select bool_and(qr_token ~ '^[0-9a-f]{32}$') as hex,
              bool_or(position(lower(full_name) in qr_token) > 0) as name_inside
       from public.participants where event_id = $1`,
      [ids.event],
    );
    const bmi = await client.query(
      `select g.bmi, g.bmi_z, g.nutrition_code, g.nutrition_label, g.nutrition_reason,
              p.sex, p.birth_date::text as birth_date, ev.event_date::text as event_date
       from public.general_results g
       join public.examinations e on e.id = g.examination_id
       join public.participants p on p.id = e.participant_id
       join public.events ev on ev.id = e.event_id
       where p.participant_no = 'K2-01'`,
    );
    return { people: people.rows[0].n, exams: exams.rows[0].n, groups: groups.rows, qr: qr.rows[0], bmi: bmi.rows[0] };
  });
  assert(summary.people === 150, String(summary.people));
  assert(summary.exams === 600, String(summary.exams));
  const byGroup = Object.fromEntries(summary.groups.map((row) => [row.code, row.n]));
  assert(byGroup.A === 38 && byGroup.B === 37 && byGroup.C === 38 && byGroup.D === 37, JSON.stringify(byGroup));
  assert(summary.qr.hex === true && summary.qr.name_inside === false, JSON.stringify(summary.qr));
  assert(Number(summary.bmi.bmi) === 18.47, JSON.stringify(summary.bmi));
  assert(summary.bmi.sex === "L" && summary.bmi.birth_date === "2018-01-04", JSON.stringify(summary.bmi));
  assert(summary.bmi.nutrition_code && summary.bmi.nutrition_code !== "tidak_dapat_ditentukan", JSON.stringify(summary.bmi));
  assert(summary.bmi.nutrition_label && summary.bmi.bmi_z !== null, JSON.stringify(summary.bmi));
});

await check("WHO BMI-for-age trigger matches the LMS formula and skips a missing sex", async () => {
  const lms = JSON.parse(readFileSync(new URL("../src/lib/clinical/who2007BmiLms.json", import.meta.url), "utf8"));
  const [l, m, s] = lms.L["107"];
  const rawZ = (18.47 / m) ** l;
  const z = Math.sign((rawZ - 1) / (l * s)) * Math.round(Math.abs((rawZ - 1) / (l * s)) * 100) / 100;
  const row = await withClient(async (client) => {
    const known = await client.query("select * from private.bmi_for_age_result(18.47, 'L', '2018-01-04', '2026-12-14')");
    const missing = await client.query("select * from private.bmi_for_age_result(18.47, 'tidak_dicatat', '2018-01-04', '2026-12-14')");
    const young = await client.query("select * from private.bmi_for_age_result(15, 'P', '2021-12-14', '2026-12-14')");
    const stored = await client.query(
      `select g.bmi_z, g.nutrition_code from public.general_results g
       join public.examinations e on e.id = g.examination_id
       join public.participants p on p.id = e.participant_id
       where p.participant_no = 'K2-01'`,
    );
    const count = await client.query("select count(*)::int as n from private.who2007_bmi_lms");
    return { known: known.rows[0], missing: missing.rows[0], young: young.rows[0], stored: stored.rows[0], n: count.rows[0].n };
  });
  assert(row.n === 336, String(row.n));
  assert(Number(row.known.bmi_z) === z, `${row.known.bmi_z} vs ${z}`);
  assert(row.stored.nutrition_code === row.known.nutrition_code, JSON.stringify(row));
  assert(Number(row.stored.bmi_z) === Number(row.known.bmi_z), JSON.stringify(row.stored));
  assert(row.missing.nutrition_code === "tidak_dapat_ditentukan", JSON.stringify(row.missing));
  assert(String(row.missing.nutrition_reason).includes("Jenis kelamin"), JSON.stringify(row.missing));
  assert(String(row.young.nutrition_reason).includes("61"), JSON.stringify(row.young));
});

await check("new THT codes are accepted and old tonsil rows still fit", async () => {
  const row = await withClient((client) => client.query(
    `select public.ent_finding_ok('tonsil_t3','kanan') as t3,
            public.ent_finding_ok('tonsil_t4','kiri') as t4,
            public.ent_finding_ok('tonsil_t2','tenggorok') as t2_old_side,
            public.ent_finding_ok('hipertrofi_tonsil','tenggorok') as old_tonsil,
            public.ent_finding_ok('serumen_sumbatan','kanan') as serumen,
            public.ent_finding_ok('otitis_eksterna','kiri') as otitis,
            public.ent_finding_ok('rinore','hidung') as rinore`,
  ));
  const flags = row.rows[0];
  assert(flags.t3 === true && flags.t4 === true && flags.old_tonsil === true, JSON.stringify(flags));
  assert(flags.t2_old_side === false, JSON.stringify(flags));
  assert(flags.serumen === true && flags.otitis === true && flags.rinore === true, JSON.stringify(flags));
});

await check("THT save stores findings and Ada kelainan together, including explicit Normal", async () => {
  const thtUser = ids.users["petugas-tht@si-rikkes.invalid"];
  const saved = await asRole("authenticated", thtUser, async (client) => {
    const exam = (await client.query(
      `select e.id, e.version from public.examinations e
       join public.participants p on p.id = e.participant_id
       join public.event_stations s on s.id = e.station_id
       where p.participant_no = 'K3-07' and s.code = 'tht' and p.event_id = $1`,
      [ids.event],
    )).rows[0];
    await client.query("savepoint before_bad");
    let rejected = false;
    try {
      await client.query(
        "select public.save_station_visit($1,$2,$3,'kelainan',$4,false,$5::jsonb)",
        [exam.id, exam.version, randomUUID(), "Rujuk", JSON.stringify({ station: "umum" })],
      );
    } catch (error) {
      rejected = error.code === "23514";
      await client.query("rollback to savepoint before_bad");
    }
    const payload = {
      station: "tht",
      hearing_performed: true,
      hearing_method: "tes bisik",
      hearing_right: "normal",
      hearing_left: "normal",
      hearing_impression: "normal",
      notes: null,
      findings: [
        { code: "serumen_sumbatan", side: "kiri", detail: null },
        { code: "tonsil_t1", side: "kanan", detail: null },
        { code: "tonsil_t3", side: "kiri", detail: null },
      ],
      sections: {
        telinga_kanan: "normal",
        telinga_kiri: "abnormal",
        hidung: "normal",
        pendengaran: "ya",
        tonsil_kanan: "1",
        tonsil_kiri: "3",
      },
    };
    const savedVisit = await client.query(
      "select public.save_station_visit($1,$2,$3,'kelainan',$4,false,$5::jsonb) as result",
      [exam.id, exam.version, randomUUID(), "Rujuk untuk evaluasi tonsil. Rujuk untuk pembersihan serumen obturan", JSON.stringify(payload)],
    );
    const row = (await client.query(
      `select e.status, e.outcome, e.recommendation, e.anjuran_text, e.normal_explicit,
              r.hearing_impression, r.section_choices
       from public.examinations e
       join public.ent_results r on r.examination_id = e.id
       where e.id = $1`,
      [exam.id],
    )).rows[0];
    const findings = (await client.query(
      "select code, side from public.ent_findings where examination_id = $1 order by code, side",
      [exam.id],
    )).rows;
    return { rejected, row, findings, result: savedVisit.rows[0].result };
  });
  assert(saved.rejected, "a mismatched station must not commit");
  assert(saved.row.status === "selesai" && saved.row.outcome === "kelainan", JSON.stringify(saved.row));
  assert(saved.row.recommendation === "rujukan", saved.row.recommendation);
  assert(saved.row.anjuran_text === "Rujuk sesuai temuan pemeriksaan THT", saved.row.anjuran_text);
  assert(saved.row.hearing_impression === "normal", saved.row.hearing_impression);
  assert(saved.row.section_choices.telinga_kanan === "normal" && saved.row.section_choices.hidung === "normal", JSON.stringify(saved.row.section_choices));
  assert(saved.findings.some((item) => item.code === "serumen_sumbatan" && item.side === "kiri"), JSON.stringify(saved.findings));
  assert(saved.findings.some((item) => item.code === "tonsil_t1" && item.side === "kanan"), JSON.stringify(saved.findings));
  assert(saved.findings.some((item) => item.code === "tonsil_t3" && item.side === "kiri"), JSON.stringify(saved.findings));
  assert(saved.result.exam.status === "selesai" && saved.result.exam.anjuran_text === "Rujuk sesuai temuan pemeriksaan THT", JSON.stringify(saved.result.exam));
  assert(saved.result.exam.ent_findings.some((item) => item.code === "serumen_sumbatan"), JSON.stringify(saved.result.exam.ent_findings));
});

await check("anjuran templates are readable by staff and writable only by an active admin", async () => {
  const seen = await asRole("authenticated", gigi, (client) => client.query(
    "select body from public.anjuran_templates where station_code = 'mata' and outcome = 'kelainan'",
  ));
  assert(seen.rows[0].body === "Konsultasi ke poli mata RSAL dr. Midiyato Suratani", seen.rows[0].body);
  const listed = await asRole("authenticated", gigi, (client) => client.query("select public.list_anjuran_templates() as rows"));
  assert(listed.rows[0].rows.length === 8, JSON.stringify(listed.rows[0].rows));
  await expectError(
    () => asRole("authenticated", gigi, (client) => client.query("update public.anjuran_templates set body = 'diubah petugas'")),
    "42501",
  );
  await expectError(
    () => asRole("authenticated", gigi, (client) => client.query("select public.set_anjuran_template('mata','kelainan','Kalimat petugas')")),
    "42501",
  );
  await expectError(
    () => asRole("authenticated", admin, (client) => client.query("select public.set_anjuran_template('mata','kelainan','')")),
    "23514",
  );
  const edited = await asRole("authenticated", admin, async (client) => {
    const exam = await client.query(
      `select e.anjuran_text from public.examinations e
       join public.participants p on p.id = e.participant_id
       join public.event_stations s on s.id = e.station_id
       where p.participant_no = 'K2-01' and s.code = 'mata'`,
    );
    await client.query("select public.set_anjuran_template('mata','kelainan','Kalimat admin yang baru')");
    const after = await client.query(
      `select e.anjuran_text from public.examinations e
       join public.participants p on p.id = e.participant_id
       join public.event_stations s on s.id = e.station_id
       where p.participant_no = 'K2-01' and s.code = 'mata'`,
    );
    const audit = await client.query("select count(*)::int as n from public.audit_events where action = 'set_anjuran_template'");
    const stored = await client.query("select body from public.anjuran_templates where station_code = 'mata' and outcome = 'kelainan'");
    return { before: exam.rows[0].anjuran_text, after: after.rows[0].anjuran_text, audit: audit.rows[0].n, body: stored.rows[0].body };
  });
  assert(edited.body === "Kalimat admin yang baru", edited.body);
  assert(edited.before === edited.after, `stored exam anjuran changed from ${edited.before} to ${edited.after}`);
  assert(edited.audit === 1, String(edited.audit));
});

await check("anjuran grants, no-op updates, and unverified print text are closed", async () => {
  const grants = await withClient((client) => client.query(
    `select grantee, table_name, privilege_type
     from information_schema.role_table_grants
     where table_schema = 'public'
       and grantee in ('anon', 'authenticated')
       and privilege_type in ('TRUNCATE', 'REFERENCES', 'TRIGGER')`,
  ));
  assert(grants.rows.length === 0, JSON.stringify(grants.rows));
  const anjuranGrants = await withClient((client) => client.query(
    `select grantee, privilege_type
     from information_schema.role_table_grants
     where table_schema = 'public' and table_name = 'anjuran_templates'
       and grantee in ('anon', 'authenticated')`,
  ));
  assert(
    anjuranGrants.rows.length === 1 && anjuranGrants.rows[0].grantee === "authenticated" && anjuranGrants.rows[0].privilege_type === "SELECT",
    JSON.stringify(anjuranGrants.rows),
  );

  const noop = await withClient(async (client) => {
    const exam = await client.query(
      `select e.id
       from public.examinations e
       join public.participants p on p.id = e.participant_id
       join public.event_stations s on s.id = e.station_id
       where p.participant_no = 'K1-04' and s.code = 'gigi'`,
    );
    const id = exam.rows[0].id;
    await client.query("alter table public.examinations disable trigger examinations_snapshot_anjuran");
    await client.query(
      `update public.examinations
       set status = 'selesai', outcome = 'kelainan', recommendation = 'rujukan',
           anjuran_text = 'Teks lama', examiner_user_id = $2, verified_at = null, normal_explicit = false
       where id = $1`,
      [id, admin],
    );
    await client.query("alter table public.examinations enable trigger examinations_snapshot_anjuran");
    const marked = await client.query("select anjuran_text, recommendation, version from public.examinations where id = $1", [id]);
    await client.query("update public.examinations set updated_at = now() where id = $1", [id]);
    const after = await client.query("select anjuran_text, recommendation, version from public.examinations where id = $1", [id]);
    return { before: marked.rows[0], after: after.rows[0] };
  });
  assert(noop.after.anjuran_text === "Teks lama" && noop.after.recommendation === "rujukan", JSON.stringify(noop));
  assert(noop.after.version === noop.before.version, JSON.stringify(noop));

  const printed = await withClient(async (client) => {
    await client.query(
      `update public.examinations
       set anjuran_text = 'rahasia belum disahkan', recommendation = 'rujukan'
       where event_id = $1 and verified_at is null and status = 'selesai'`,
      [ids.event],
    );
    await client.query(
      `update public.examinations
       set anjuran_text = coalesce(anjuran_text, 'anjuran yang sudah disahkan')
       where event_id = $1 and verified_at is not null and status = 'selesai'`,
      [ids.event],
    );
    return true;
  });
  assert(printed, "prepared print rows");
  const clerk = await asRole("authenticated", cetak, (client) => client.query("select public.event_print_bundle($1) as payload", [ids.event]));
  const clerkExams = clerk.rows[0].payload.students.flatMap((student) => student.exams);
  const hidden = clerkExams.filter((exam) => exam.verified_at == null);
  const shown = clerkExams.filter((exam) => exam.verified_at != null && exam.status === "selesai");
  assert(hidden.length > 0 && hidden.every((exam) => exam.anjuran_text == null && exam.recommendation == null), JSON.stringify(hidden[0]));
  assert(shown.some((exam) => exam.anjuran_text === "anjuran yang sudah disahkan" || exam.recommendation), "signed exams lost their anjuran");
  const adminBundle = await asRole("authenticated", admin, (client) => client.query("select public.event_print_bundle($1) as payload", [ids.event]));
  const adminHidden = adminBundle.rows[0].payload.students.flatMap((student) => student.exams).filter((exam) => exam.verified_at == null && exam.anjuran_text === "rahasia belum disahkan");
  assert(adminHidden.length > 0, "admin should still see unverified anjuran text");
});

await check("new public tables are not granted to anon or authenticated", async () => {
  const probe = await withClient(async (client) => {
    await client.query("create table public._grant_probe (id integer)");
    const created = await client.query(
      `select grantee, privilege_type
       from information_schema.role_table_grants
       where table_schema = 'public' and table_name = '_grant_probe'
         and grantee in ('anon', 'authenticated')`,
    );
    await client.query("drop table public._grant_probe");
    const anjuran = await client.query(
      `select grantee, privilege_type
       from information_schema.role_table_grants
       where table_schema = 'public' and table_name = 'anjuran_templates'
         and grantee in ('anon', 'authenticated')`,
    );
    const anonExec = await client.query(
      "select has_function_privilege('anon', 'public.add_event_member_by_email(uuid,text,text,text,text)', 'execute') as anon_exec, has_function_privilege('authenticated', 'public.add_event_member_by_email(uuid,text,text,text,text)', 'execute') as auth_exec",
    );
    return { created: created.rows, anjuran: anjuran.rows, fn: anonExec.rows[0] };
  });
  assert(probe.created.length === 0, JSON.stringify(probe.created));
  assert(probe.anjuran.every((row) => row.grantee !== "anon"), JSON.stringify(probe.anjuran));
  assert(!probe.anjuran.some((row) => row.privilege_type === "MAINTAIN" || row.privilege_type === "TRUNCATE"), JSON.stringify(probe.anjuran));
  assert(probe.anjuran.some((row) => row.grantee === "authenticated" && row.privilege_type === "SELECT"), JSON.stringify(probe.anjuran));
  assert(probe.anjuran.filter((row) => row.grantee === "authenticated").every((row) => row.privilege_type === "SELECT"), JSON.stringify(probe.anjuran));
  assert(probe.fn.anon_exec === false && probe.fn.auth_exec === true, JSON.stringify(probe.fn));
});

await check("an event admin adds a member by email and others learn nothing about the address", async () => {
  const added = await asRole("authenticated", admin, async (client) => {
    const id = await client.query(
      "select public.add_event_member_by_email($1, 'Tanpa-Akses@si-rikkes.invalid', 'verifikator') as id",
      [ids.event],
    );
    const row = await client.query("select role, status, user_id from public.event_memberships where id = $1", [id.rows[0].id]);
    return row.rows[0];
  });
  assert(added.role === "verifikator" && added.status === "active" && added.user_id === outsider, JSON.stringify(added));
  await expectError(
    () => asRole("authenticated", admin, async (client) => {
      await client.query("select public.add_event_member_by_email($1, 'tanpa-akses@si-rikkes.invalid', 'verifikator')", [ids.event]);
      await client.query("select public.add_event_member_by_email($1, 'tanpa-akses@si-rikkes.invalid', 'koordinator')", [ids.event]);
    }),
    "23505",
    "sudah menjadi anggota",
  );
  await expectError(
    () => asRole("authenticated", admin, (client) => client.query(
      "select public.add_event_member_by_email($1, 'tidak-ada@example.com', 'verifikator')",
      [ids.event],
    )),
    "P0001",
    "akun tidak ditemukan",
  );
  for (const email of ["tanpa-akses@si-rikkes.invalid", "tidak-ada@example.com"]) {
    await expectError(
      () => asRole("authenticated", gigi, (client) => client.query(
        "select public.add_event_member_by_email($1, $2, 'verifikator')",
        [ids.event, email],
      )),
      "42501",
    );
  }
});

await check("koreksi accepts the new chips and leaves stored rows unchanged", async () => {
  const result = await withClient(async (client) => {
    await client.query("begin");
    const before = await client.query("select correction, count(*)::int as n from public.eye_results group by correction order by correction");
    const sample = await client.query("select examination_id, correction from public.eye_results limit 1");
    await client.query("update public.eye_results set correction = 'lensa_kontak' where examination_id = $1", [sample.rows[0].examination_id]);
    await client.query("update public.eye_results set correction = $2 where examination_id = $1", [sample.rows[0].examination_id, sample.rows[0].correction]);
    let rejected = false;
    await client.query("savepoint bad_correction");
    try {
      await client.query("update public.eye_results set correction = 'kacamata_salah' where examination_id = $1", [sample.rows[0].examination_id]);
    } catch (error) {
      rejected = error.code === "23514";
      await client.query("rollback to savepoint bad_correction");
    }
    const after = await client.query("select correction, count(*)::int as n from public.eye_results group by correction order by correction");
    await client.query("rollback");
    return { before: before.rows, after: after.rows, rejected };
  });
  assert(result.rejected, "an unknown koreksi value was stored");
  assert(JSON.stringify(result.before) === JSON.stringify(result.after), JSON.stringify(result));
});

await check("event bootstrap is one payload and open_station_exam returns the station", async () => {
  const boot = await asRole("authenticated", umum, (client) => client.query(
    "select public.event_bootstrap($1) as payload",
    [ids.event],
  ));
  const payload = boot.rows[0].payload;
  assert(payload.membership.role === "petugas" && payload.membership.station_code === "umum", JSON.stringify(payload.membership));
  assert(payload.roster.some((row) => row.participant_no === "K2-01" && row.full_name), "roster missing K2-01");
  assert(!JSON.stringify(payload.roster[0]).includes("qr_token"), "roster must not carry the QR token");
  assert(payload.dashboard.registered === payload.roster.length, JSON.stringify({ registered: payload.dashboard.registered, roster: payload.roster.length }));
  assert(Array.isArray(payload.incomplete), "incomplete list missing");
  const opened = await asRole("authenticated", ids.users["petugas-tht@si-rikkes.invalid"], async (client) => {
    const person = await client.query(
      "select id from public.participants where event_id = $1 and participant_no = 'K3-07'",
      [ids.event],
    );
    const first = await client.query("select public.open_station_exam($1, 'tht') as payload", [person.rows[0].id]);
    const second = await client.query("select public.open_station_exam($1, 'tht') as payload", [person.rows[0].id]);
    return { first: first.rows[0].payload, second: second.rows[0].payload };
  });
  assert(opened.first.ok === true && opened.first.student.participant_no === "K3-07", JSON.stringify(opened.first.student));
  assert(opened.first.exam.id === opened.second.exam.id, "opening twice must not create a second exam");
  assert(opened.first.exam.version === opened.second.exam.version, JSON.stringify(opened));
  await expectError(
    () => asRole("anon", null, (client) => client.query("select public.event_bootstrap($1)", [ids.event])),
    "42501",
  );
  await expectError(
    () => asRole("authenticated", umum, async (client) => {
      const person = await client.query(
        "select id from public.participants where event_id = $1 and participant_no = 'K3-07'",
        [ids.event],
      );
      return client.query("select public.open_station_exam($1, 'tht')", [person.rows[0].id]);
    }),
    "42501",
  );
});

await check("rpc access matches direct table select under RLS", async () => {
  const fixtures = await withClient(async (client) => {
    const verified = (await client.query(
      `select p.id as participant_id, e.id as exam_id
       from public.examinations e
       join public.participants p on p.id = e.participant_id
       join public.event_stations s on s.id = e.station_id
       where p.event_id = $1 and s.code = 'gigi' and e.verified_at is not null
         and exists (select 1 from public.dental_findings f where f.examination_id = e.id)
       limit 1`,
      [ids.event],
    )).rows[0];
    const unverified = (await client.query(
      `select p.id as participant_id, e.id as exam_id
       from public.examinations e
       join public.participants p on p.id = e.participant_id
       join public.event_stations s on s.id = e.station_id
       where p.event_id = $1 and s.code = 'gigi' and e.verified_at is null
         and exists (select 1 from public.dental_findings f where f.examination_id = e.id)
       limit 1`,
      [ids.event],
    )).rows[0];
    assert(verified && unverified, "need a verified dental exam and an unverified dental exam");
    return { verified, unverified };
  });
  const actors = [
    ["admin", admin],
    ["registrasi", registrasi],
    ["verifikator", verifikator],
    ["koordinator", koordinator],
    ["petugas_cetak", cetak],
    ["petugas-umum", umum],
    ["petugas-gigi", gigi],
  ];
  for (const [label, userId] of actors) {
    const seen = await asRole("authenticated", userId, async (client) => {
      const before = (await client.query("select count(*)::int as n from public.examinations where event_id = $1", [ids.event])).rows[0].n;
      const dental = (await client.query("select count(*)::int as n from public.dental_findings where examination_id = $1", [fixtures.verified.exam_id])).rows[0].n;
      const hiddenDental = (await client.query("select count(*)::int as n from public.dental_findings where examination_id = $1", [fixtures.unverified.exam_id])).rows[0].n;
      const names = (await client.query("select count(*)::int as n from public.participants where id = $1", [fixtures.verified.participant_id])).rows[0].n;
      const visibleGigi = new Set((await client.query(
        `select distinct f.finding_code as code from public.dental_findings f
         join public.examinations e on e.id = f.examination_id where e.event_id = $1`,
        [ids.event],
      )).rows.map((row) => row.code));
      const visibleTht = new Set((await client.query(
        `select distinct f.code from public.ent_findings f
         join public.examinations e on e.id = f.examination_id where e.event_id = $1`,
        [ids.event],
      )).rows.map((row) => row.code));
      async function open(participantId, station) {
        await client.query("savepoint open_try");
        try {
          const row = await client.query("select public.open_station_exam($1, $2) as payload", [participantId, station]);
          await client.query("release savepoint open_try");
          return { denied: false, payload: row.rows[0].payload };
        } catch (error) {
          await client.query("rollback to savepoint open_try");
          if (error.code !== "42501") throw error;
          return { denied: true, payload: null };
        }
      }
      const gigi = await open(fixtures.verified.participant_id, "gigi");
      const hidden = await open(fixtures.unverified.participant_id, "gigi");
      const after = (await client.query("select count(*)::int as n from public.examinations where event_id = $1", [ids.event])).rows[0].n;
      const boot = (await client.query("select public.event_bootstrap($1) as payload", [ids.event])).rows[0].payload;
      return { before, after, dental, hiddenDental, names, visibleGigi, visibleTht, gigi, hidden, boot };
    });
    assert(seen.after === seen.before, `${label} created an exam (${seen.before} -> ${seen.after})`);
    const gigiFindings = seen.gigi.payload?.exam?.dental_findings ?? [];
    const hiddenFindings = seen.hidden.payload?.exam?.dental_findings ?? [];
    if (seen.dental === 0) assert(gigiFindings.length === 0, `${label} received verified dental findings a direct select hides`);
    else assert(!seen.gigi.denied && gigiFindings.length > 0, `${label} hid verified dental findings a direct select shows`);
    if (seen.hiddenDental === 0) assert(hiddenFindings.length === 0, `${label} received unverified dental findings a direct select hides`);
    else assert(!seen.hidden.denied && hiddenFindings.length > 0, `${label} hid unverified dental findings a direct select shows`);
    if (label === "registrasi" || label === "koordinator") {
      assert(seen.gigi.denied && seen.hidden.denied, `${label} was not refused`);
      assert((seen.boot.dashboard.findings ?? []).length === 0, `${label} dashboard still lists clinical findings`);
    }
    if (label === "petugas_cetak") {
      assert(!seen.gigi.denied && seen.gigi.payload?.exam?.dental_findings?.length > 0, "print role should read a verified exam");
      assert(!seen.hidden.denied && seen.hidden.payload?.exam == null, "print role must not receive an unverified exam");
    }
    if (label === "petugas-umum") {
      assert(seen.gigi.denied && seen.hidden.denied, "umum petugas opened the dental station");
      assert((seen.boot.dashboard.by_station ?? []).every((row) => row.code === "umum"), JSON.stringify(seen.boot.dashboard.by_station));
      assert((seen.boot.dashboard.findings ?? []).every((row) => row.station === "umum"), JSON.stringify(seen.boot.dashboard.findings));
    }
    if (label === "petugas-gigi") {
      assert((seen.boot.dashboard.by_station ?? []).every((row) => row.code === "gigi"), JSON.stringify(seen.boot.dashboard.by_station));
      assert((seen.boot.dashboard.findings ?? []).every((row) => row.station === "gigi"), JSON.stringify(seen.boot.dashboard.findings));
    }
    const rosterIds = (seen.boot.roster ?? []).map((row) => row.id);
    if (seen.names === 0) assert(!rosterIds.includes(fixtures.verified.participant_id), `${label} roster names a hidden student`);
    else assert(rosterIds.includes(fixtures.verified.participant_id), `${label} roster dropped a visible student`);
    for (const item of seen.boot.dashboard.findings ?? []) {
      const visible = item.station === "gigi" ? seen.visibleGigi : item.station === "tht" ? seen.visibleTht : null;
      if (!visible) continue;
      assert(visible.has(item.code), `${label} dashboard finding ${item.station}/${item.code} is not visible in a direct select`);
    }
    if (label === "koordinator") {
      assert(seen.boot.roster.length === 0 && seen.boot.incomplete.length === 0, "koordinator received student names");
    }
  }
});

await check("find_participant uses the event number and does not leak another event", async () => {
  const row = await asRole("authenticated", umum, (client) => client.query(
    "select public.find_participant($1, 'K2-01') as hit, public.find_participant($1, 'X1-01') as other",
    [ids.event],
  ));
  const hit = row.rows[0].hit;
  assert(hit.participant_no === "K2-01" && hit.full_name.includes("Siswa"), JSON.stringify(hit));
  assert(row.rows[0].other === null, JSON.stringify(row.rows[0].other));
  await expectError(
    () => asRole("anon", null, (client) => client.query("select public.find_participant($1, 'K2-01')", [ids.event])),
    "42501",
  );
});

await check("other-event admin cannot be used to read this event's dashboard", async () => {
  await expectError(
    () => asRole("authenticated", admin2, (client) => client.query("select public.dashboard_aggregate($1::uuid)", [ids.event])),
    "42501",
  );
});

await check("validator search_path is pinned and dental touch trigger is not executable by anon", async () => {
  const row = await withClient(async (client) => {
    const priv = await client.query(
      `select has_function_privilege('anon', 'public.tg_touch_dental()', 'execute') as anon_exec,
              has_function_privilege('authenticated', 'public.tg_touch_dental()', 'execute') as auth_exec`,
    );
    const paths = await client.query(
      `select p.proname, p.proconfig
       from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public'
         and p.proname in ('is_valid_fdi', 'is_valid_visus', 'ent_finding_ok', 'dental_finding_shape_ok')`,
    );
    return { priv: priv.rows[0], paths: paths.rows };
  });
  assert(row.priv.anon_exec === false && row.priv.auth_exec === false, JSON.stringify(row.priv));
  assert(row.paths.length === 4, "expected four validator functions");
  for (const fn of row.paths) {
    const config = (fn.proconfig ?? []).join(",");
    assert(config.includes("search_path=public, pg_catalog"), `${fn.proname} ${config}`);
  }
});

await check("hosted seed leaves auth refs null and first-admin SQL matches the schema", async () => {
  const hostedDb = "si_rikkes_hosted_seed";
  execFileSync("dropdb", ["--if-exists", hostedDb], { stdio: "pipe" });
  execFileSync("createdb", [hostedDb], { stdio: "pipe" });
  for (const file of [
    "supabase/tests/00_local_auth_stub.sql",
    "supabase/migrations/20261206100000_schema.sql",
    "supabase/migrations/20261206110000_rls.sql",
    "supabase/migrations/20261206120000_functions.sql",
    "supabase/migrations/20261206130000_harden_trigger_fn_and_search_path.sql",
    "supabase/migrations/20261206140000_bmi_for_age_status.sql",
    "supabase/migrations/20261206150000_ent_tap_findings.sql",
    "supabase/migrations/20261206160000_atomic_station_save.sql",
    "supabase/migrations/20261206170000_find_participant.sql",
    "supabase/migrations/20261206180000_one_round_trip.sql",
    "supabase/migrations/20261206190000_rpc_matches_rls.sql",
    "supabase/migrations/20261206200000_list_event_staff.sql",
    "supabase/migrations/20261206210000_umum_section_choices.sql",
    "supabase/migrations/20261206220000_verification_counts.sql",
    "supabase/migrations/20261206230000_list_events_and_print_bundle.sql",
    "supabase/migrations/20261206240000_print_bundle_matches_rls.sql",
    "supabase/migrations/20261206250000_print_umum_section_choices.sql",
    "supabase/migrations/20261207023000_dmft_by_finding.sql",
    "supabase/migrations/20261207033000_record_prints.sql",
    "supabase/migrations/20261207160000_dashboard_ignores_sextant.sql",
    "supabase/migrations/20261207210000_visus_4_60.sql",
    "supabase/migrations/20261207230000_anjuran_templates.sql",
    "supabase/migrations/20261207240000_anjuran_template_grants.sql",
    "supabase/migrations/20261216100000_revoke_default_privileges.sql",
    "supabase/migrations/20261216110000_eye_correction_values.sql",
    "supabase/migrations/20261216120000_add_member_by_email.sql",
    "supabase/migrations/20261216230000_staff_usernames.sql",
    "supabase/seed/synthetic_hosted.sql",
  ]) {
    psqlFileOn(hostedDb, file);
  }
  psqlFileOn(hostedDb, "supabase/seed/synthetic_hosted.sql");
  const client = new Client({ host: "/var/run/postgresql", database: hostedDb });
  await client.connect();
  try {
    const people = await client.query(
      `select count(*)::int as n from public.participants p
       join public.events e on e.id = p.event_id
       where e.school_name = 'SDN 02 Tanjungpinang Kota'`,
    );
    assert(people.rows[0].n === 150, String(people.rows[0].n));
    const empty = await client.query(
      `select
         (select count(*)::int from auth.users) as users,
         (select count(*)::int from public.staff_profiles) as profiles,
         (select count(*)::int from public.event_memberships) as members,
         (select count(*)::int from public.events where created_by is not null) as created_by,
         (select count(*)::int from public.examinations where examiner_user_id is not null or verified_by is not null or verified_at is not null) as exam_users,
         (select count(*)::int from public.report_print_jobs) as prints`,
    );
    assert(empty.rows[0].users === 0, JSON.stringify(empty.rows[0]));
    assert(empty.rows[0].profiles === 0 && empty.rows[0].members === 0, JSON.stringify(empty.rows[0]));
    assert(empty.rows[0].created_by === 0 && empty.rows[0].exam_users === 0 && empty.rows[0].prints === 0, JSON.stringify(empty.rows[0]));
    const index = await client.query(
      `select m.index_status, m.dmft_total, m.perm_total
       from public.dental_exam_meta m
       join public.examinations e on e.id = m.examination_id
       join public.participants p on p.id = e.participant_id
       where p.participant_no = 'K2-01'`,
    );
    assert(index.rows[0].index_status === "lengkap", JSON.stringify(index.rows[0]));
    assert(Number(index.rows[0].dmft_total) === 3 && Number(index.rows[0].perm_total) === 3, JSON.stringify(index.rows[0]));
    await client.query(
      `insert into auth.users (id, email) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin@example.com')`,
    );
  } finally {
    await client.end();
  }
  psqlFileOn(hostedDb, "supabase/bootstrap/first_admin.sql");
  const after = new Client({ host: "/var/run/postgresql", database: hostedDb });
  await after.connect();
  try {
    const row = await after.query(
      `select m.role, m.station_id, m.status, p.full_name
       from public.event_memberships m
       join public.staff_profiles p on p.user_id = m.user_id
       where m.event_id = '30cd5838-4d10-4f00-93ef-a2c61550e658'`,
    );
    assert(row.rowCount === 1, "bootstrap did not insert one admin");
    assert(row.rows[0].role === "admin" && row.rows[0].station_id == null && row.rows[0].status === "active", JSON.stringify(row.rows[0]));
    assert(row.rows[0].full_name === "Admin SI-RIKKES", row.rows[0].full_name);
    const staff = [
      ["seta.fransiskus+umum@gmail.com", "11111111-1111-4111-8111-111111111101"],
      ["seta.fransiskus+gigi@gmail.com", "11111111-1111-4111-8111-111111111102"],
      ["seta.fransiskus+tht@gmail.com", "11111111-1111-4111-8111-111111111103"],
      ["seta.fransiskus+mata@gmail.com", "11111111-1111-4111-8111-111111111104"],
      ["seta.fransiskus+verif@gmail.com", "11111111-1111-4111-8111-111111111105"],
      ["seta.fransiskus+registrasi@gmail.com", "11111111-1111-4111-8111-111111111106"],
    ];
    for (const [email, id] of staff) {
      await after.query("insert into auth.users (id, email) values ($1, $2)", [id, email]);
    }
  } finally {
    await after.end();
  }
  psqlFileOn(hostedDb, "supabase/bootstrap/test_staff.sql");
  psqlFileOn(hostedDb, "supabase/bootstrap/test_staff.sql");
  const staffClient = new Client({ host: "/var/run/postgresql", database: hostedDb });
  await staffClient.connect();
  try {
    const assigned = await staffClient.query(
      `select u.email, m.role, s.code as station
       from public.event_memberships m
       join auth.users u on u.id = m.user_id
       left join public.event_stations s on s.id = m.station_id
       where m.event_id = '30cd5838-4d10-4f00-93ef-a2c61550e658'
         and u.email like 'seta.fransiskus+%@gmail.com'
       order by u.email`,
    );
    const byEmail = Object.fromEntries(assigned.rows.map((row) => [row.email, row]));
    assert(assigned.rowCount === 6, JSON.stringify(assigned.rows));
    assert(byEmail["seta.fransiskus+umum@gmail.com"].role === "petugas" && byEmail["seta.fransiskus+umum@gmail.com"].station === "umum");
    assert(byEmail["seta.fransiskus+gigi@gmail.com"].role === "petugas" && byEmail["seta.fransiskus+gigi@gmail.com"].station === "gigi");
    assert(byEmail["seta.fransiskus+tht@gmail.com"].role === "petugas" && byEmail["seta.fransiskus+tht@gmail.com"].station === "tht");
    assert(byEmail["seta.fransiskus+mata@gmail.com"].role === "petugas" && byEmail["seta.fransiskus+mata@gmail.com"].station === "mata");
    assert(byEmail["seta.fransiskus+verif@gmail.com"].role === "verifikator" && byEmail["seta.fransiskus+verif@gmail.com"].station == null);
    assert(byEmail["seta.fransiskus+registrasi@gmail.com"].role === "registrasi" && byEmail["seta.fransiskus+registrasi@gmail.com"].station == null);
  } finally {
    await staffClient.end();
  }
});

console.log(`\nDB tests: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}
