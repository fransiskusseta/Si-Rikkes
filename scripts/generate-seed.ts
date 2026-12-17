import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  EVENT1,
  EVENT2,
  EVENT2_PARTICIPANT,
  USERS,
  buildStudents,
  classId,
  examId,
  groupId,
  stableId,
  stationId,
  type ExamSeed,
  type FindingSeed,
  type StationCode,
  type StudentSeed,
} from "../src/lib/synthetic/cohort";

function q(value: string | null | undefined): string {
  if (value == null) return "null";
  return `'${value.replace(/'/g, "''")}'`;
}

function num(value: number | null | undefined): string {
  if (value == null) return "null";
  return String(value);
}

function bool(value: boolean | null | undefined): string {
  if (value == null) return "null";
  return value ? "true" : "false";
}

const STATIONS: { code: StationCode; name: string; sort: number }[] = [
  { code: "umum", name: "Umum", sort: 1 },
  { code: "gigi", name: "Gigi dan mulut", sort: 2 },
  { code: "tht", name: "THT", sort: 3 },
  { code: "mata", name: "Mata", sort: 4 },
];

const EXAMINER: Record<StationCode, string> = {
  umum: USERS.umum.id,
  gigi: USERS.gigi.id,
  tht: USERS.tht.id,
  mata: USERS.mata.id,
};

function examSql(
  eventId: string,
  participantId: string,
  participantNo: string,
  code: StationCode,
  exam: ExamSeed,
  hosted = false,
): string[] {
  const id = examId(participantNo, code);
  const station = stationId(eventId, code);
  const examinerSql = hosted || exam.status === "belum_diperiksa" ? "null" : q(EXAMINER[code]);
  const verifiedBySql = hosted || !exam.verified ? "null" : q(USERS.verifikator.id);
  const verifiedAtSql = hosted || !exam.verified ? "null" : "'2026-12-14 03:20:00+00'";
  const lines: string[] = [];
  if (hosted) {
    lines.push(
      `insert into public.examinations (id, event_id, participant_id, station_id, status, outcome, not_done_reason, recommendation, normal_explicit, examiner_user_id, verified_by, verified_at, version) select ${q(id)}, ${q(eventId)}, ${q(participantId)}, s.id, ${q(exam.status)}, ${q(exam.outcome)}, ${q(exam.notDoneReason)}, ${q(exam.recommendation)}, ${bool(exam.normalExplicit)}, null, null, null, 1 from public.event_stations s where s.event_id = ${q(eventId)} and s.code = ${q(code)} on conflict (participant_id, station_id) do nothing;`,
    );
  } else {
    lines.push(
      `insert into public.examinations (id, event_id, participant_id, station_id, status, outcome, not_done_reason, recommendation, normal_explicit, examiner_user_id, verified_by, verified_at, version) values (${q(id)}, ${q(eventId)}, ${q(participantId)}, ${q(station)}, ${q(exam.status)}, ${q(exam.outcome)}, ${q(exam.notDoneReason)}, ${q(exam.recommendation)}, ${bool(exam.normalExplicit)}, ${examinerSql}, ${verifiedBySql}, ${verifiedAtSql}, 1);`,
    );
  }
  if (exam.general) {
    const g = exam.general;
    lines.push(
      `insert into public.general_results (examination_id, weight_kg, height_cm, complaint, physical_findings, other_findings) values (${q(id)}, ${num(g.weightKg)}, ${num(g.heightCm)}, ${q(g.complaint)}, ${q(g.physical)}, ${q(g.other)})${hosted ? " on conflict (examination_id) do nothing" : ""};`,
    );
  }
  if (exam.dental) {
    for (const tooth of exam.dental.teeth) {
      lines.push(
        `insert into public.dental_tooth_status (id, examination_id, fdi, presence) values (${q(stableId(`tooth:${participantNo}:${tooth.fdi}`))}, ${q(id)}, ${tooth.fdi}, ${q(tooth.presence)})${hosted ? " on conflict (examination_id, fdi) do nothing" : ""};`,
      );
    }
    exam.dental.findings.forEach((finding, index) => {
      lines.push(findingSql(participantNo, id, index, finding, hosted));
    });
    lines.push(
      `insert into public.dental_exam_meta (examination_id, explicit_normal_recorded, protocol_complete) values (${q(id)}, ${bool(exam.dental.explicitNormal)}, ${bool(exam.dental.protocolComplete)}) on conflict (examination_id) do update set explicit_normal_recorded = excluded.explicit_normal_recorded, protocol_complete = excluded.protocol_complete;`,
    );
  }
  if (exam.ent) {
    const ent = exam.ent;
    lines.push(
      `insert into public.ent_results (examination_id, hearing_performed, hearing_method, hearing_right, hearing_left, hearing_impression, notes) values (${q(id)}, ${bool(ent.hearingPerformed)}, ${q(ent.hearingMethod)}, ${q(ent.hearingRight)}, ${q(ent.hearingLeft)}, ${q(ent.hearingImpression)}, ${q(ent.notes)})${hosted ? " on conflict (examination_id) do nothing" : ""};`,
    );
    ent.findings.forEach((finding, index) => {
      lines.push(
        `insert into public.ent_findings (id, examination_id, code, side, detail) values (${q(stableId(`ent:${participantNo}:${index}:${finding.code}`))}, ${q(id)}, ${q(finding.code)}, ${q(finding.side)}, ${q(finding.detail)})${hosted ? " on conflict (examination_id, code, side) do nothing" : ""};`,
      );
    });
  }
  if (exam.eye) {
    const eye = exam.eye;
    lines.push(
      `insert into public.eye_results (examination_id, method, distance_m, correction, visus_od, visus_os, refraction_performed, refraction_od, refraction_os, notes) values (${q(id)}, ${q(eye.method)}, ${num(eye.distanceM)}, ${q(eye.correction)}, ${q(eye.visusOd)}, ${q(eye.visusOs)}, ${bool(eye.refractionPerformed)}, ${q(eye.refractionOd)}, ${q(eye.refractionOs)}, ${q(eye.notes)})${hosted ? " on conflict (examination_id) do nothing" : ""};`,
    );
    eye.findings.forEach((finding, index) => {
      lines.push(
        `insert into public.eye_findings (id, examination_id, code, side, detail) values (${q(stableId(`eye:${participantNo}:${index}:${finding.code}`))}, ${q(id)}, ${q(finding.code)}, ${q(finding.side)}, ${q(finding.detail)})${hosted ? " on conflict (examination_id, code, side) do nothing" : ""};`,
      );
    });
  }
  return lines;
}

function findingSql(participantNo: string, examinationId: string, index: number, finding: FindingSeed, hosted = false): string {
  const conflict = hosted
    ? " on conflict (examination_id, finding_code, location_type, fdi, sextant, anatomical_site, filling_has_caries, hygiene, malocclusion, lesion) do nothing"
    : "";
  return `insert into public.dental_findings (id, examination_id, finding_code, location_type, fdi, sextant, anatomical_site, filling_has_caries, hygiene, malocclusion, lesion, detail) values (${q(stableId(`finding:${participantNo}:${index}:${finding.code}:${finding.fdi ?? ""}:${finding.sextant ?? ""}:${finding.site ?? ""}`))}, ${q(examinationId)}, ${q(finding.code)}, ${q(finding.location)}, ${finding.fdi ?? "null"}, ${q(finding.sextant)}, ${q(finding.site)}, ${bool(finding.fillingHasCaries)}, ${q(finding.hygiene)}, ${q(finding.malocclusion)}, ${q(finding.lesion)}, ${q(finding.detail)})${conflict};`;
}

function eventShell(event: typeof EVENT1 | typeof EVENT2, hosted = false): string[] {
  const lines: string[] = [];
  lines.push(
    `insert into public.events (id, name, activity_kind, location, event_date, status, institution_name, school_name, notes, created_by) values (${q(event.id)}, ${q(event.name)}, ${q(event.activityKind)}, ${q(event.location)}, ${q(event.eventDate)}, ${q(event.status)}, ${q(event.institutionName)}, ${q(event.schoolName)}, ${q(event.notes)}, ${hosted ? "null" : q(event.createdBy)})${hosted ? " on conflict (id) do nothing" : ""};`,
  );
  for (const station of STATIONS) {
    lines.push(
      `insert into public.event_stations (id, event_id, code, name, sort_order, required) values (${q(stationId(event.id, station.code))}, ${q(event.id)}, ${q(station.code)}, ${q(station.name)}, ${station.sort}, true)${hosted ? " on conflict (event_id, code) do nothing" : ""};`,
    );
  }
  for (const group of [
    ["A", "Kelompok A", 1],
    ["B", "Kelompok B", 2],
    ["C", "Kelompok C", 3],
    ["D", "Kelompok D", 4],
  ] as const) {
    lines.push(
      `insert into public.event_groups (id, event_id, code, label, sort_order) values (${q(groupId(event.id, group[0]))}, ${q(event.id)}, ${q(group[0])}, ${q(group[1])}, ${group[2]})${hosted ? " on conflict (event_id, code) do nothing" : ""};`,
    );
  }
  return lines;
}

function participantSql(
  eventId: string,
  student: Pick<StudentSeed, "id" | "participantNo" | "fullName" | "className" | "groupCode" | "sex" | "birthDate" | "qrToken">,
  hosted = false,
): string {
  if (!hosted) {
    return `insert into public.participants (id, event_id, participant_no, full_name, class_id, group_id, sex, birth_date, qr_token) values (${q(student.id)}, ${q(eventId)}, ${q(student.participantNo)}, ${q(student.fullName)}, ${q(classId(eventId, student.className))}, ${q(groupId(eventId, student.groupCode))}, ${q(student.sex)}, ${q(student.birthDate)}, ${q(student.qrToken)});`;
  }
  return `insert into public.participants (id, event_id, participant_no, full_name, class_id, group_id, sex, birth_date, qr_token) select ${q(student.id)}, ${q(eventId)}, ${q(student.participantNo)}, ${q(student.fullName)}, c.id, g.id, ${q(student.sex)}, ${q(student.birthDate)}::date, ${q(student.qrToken)} from public.event_classes c join public.event_groups g on g.event_id = c.event_id and g.code = ${q(student.groupCode)} where c.event_id = ${q(eventId)} and c.name = ${q(student.className)} on conflict (event_id, participant_no) do nothing;`;
}

export function renderSeedSql(): string {
  const students = buildStudents();
  const lines: string[] = [];
  lines.push(`-- Synthetic seed for local Postgres with supabase/tests/00_local_auth_stub.sql applied.`);
  lines.push(`-- Do not run against a database that will store real children.`);
  lines.push(`-- Hosted Supabase Auth users are not created by this file; see README.`);
  lines.push(`begin;`);
  for (const staff of Object.values(USERS)) {
    lines.push(
      `insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values (${q(staff.id)}, ${q(staff.email)}, '{}'::jsonb, '{}'::jsonb);`,
    );
    lines.push(`insert into public.staff_profiles (user_id, full_name) values (${q(staff.id)}, ${q(staff.fullName)});`);
  }
  lines.push(...eventShell(EVENT1));
  for (let n = 1; n <= 6; n += 1) {
    lines.push(
      `insert into public.event_classes (id, event_id, name, sort_order) values (${q(classId(EVENT1.id, String(n)))}, ${q(EVENT1.id)}, ${q(String(n))}, ${n});`,
    );
  }
  lines.push(...eventShell(EVENT2));
  lines.push(
    `insert into public.event_classes (id, event_id, name, sort_order) values (${q(classId(EVENT2.id, "1"))}, ${q(EVENT2.id)}, '1', 1);`,
  );

  const memberships: [string, string, string, string | null][] = [
    [EVENT1.id, USERS.admin.id, "admin", null],
    [EVENT1.id, USERS.registrasi.id, "registrasi", null],
    [EVENT1.id, USERS.umum.id, "petugas", stationId(EVENT1.id, "umum")],
    [EVENT1.id, USERS.gigi.id, "petugas", stationId(EVENT1.id, "gigi")],
    [EVENT1.id, USERS.tht.id, "petugas", stationId(EVENT1.id, "tht")],
    [EVENT1.id, USERS.mata.id, "petugas", stationId(EVENT1.id, "mata")],
    [EVENT1.id, USERS.verifikator.id, "verifikator", null],
    [EVENT1.id, USERS.koordinator.id, "koordinator", null],
    [EVENT1.id, USERS.cetak.id, "petugas_cetak", null],
    [EVENT2.id, USERS.admin2.id, "admin", null],
    [EVENT2.id, USERS.petugas2.id, "petugas", stationId(EVENT2.id, "umum")],
  ];
  for (const [eventId, userId, role, station] of memberships) {
    lines.push(
      `insert into public.event_memberships (id, event_id, user_id, role, station_id, status) values (${q(stableId(`member:${eventId}:${userId}`))}, ${q(eventId)}, ${q(userId)}, ${q(role)}, ${station ? q(station) : "null"}, 'active');`,
    );
  }

  for (const student of students) {
    lines.push(participantSql(EVENT1.id, student));
    (["umum", "gigi", "tht", "mata"] as const).forEach((code) => {
      lines.push(...examSql(EVENT1.id, student.id, student.participantNo, code, student.exams[code]));
    });
  }
  lines.push(participantSql(EVENT2.id, EVENT2_PARTICIPANT));
  lines.push(
    ...examSql(EVENT2.id, EVENT2_PARTICIPANT.id, EVENT2_PARTICIPANT.participantNo, "umum", {
      status: "belum_diperiksa",
      outcome: "belum_dinilai",
      normalExplicit: false,
      recommendation: null,
      notDoneReason: null,
      verified: false,
    }),
  );

  const printed = students.find((student) => student.participantNo === "K6-01");
  if (!printed) throw new Error("K6-01 missing");
  lines.push(
    `insert into public.report_print_jobs (id, event_id, participant_id, report_version, status, printed_by, printed_at) values (${q(stableId("print:K6-01"))}, ${q(EVENT1.id)}, ${q(printed.id)}, 1, 'printed', ${q(USERS.cetak.id)}, '2026-12-14 03:40:00+00');`,
  );
  lines.push(`commit;`);
  return `${lines.join("\n")}\n`;
}

export function renderHostedSeedSql(): string {
  const students = buildStudents();
  const lines: string[] = [];
  lines.push(`-- Hosted-safe synthetic seed for project oebrrokxmtlbkzrggrlc.`);
  lines.push(`-- Does not write auth.users, public.staff_profiles, or public.event_memberships.`);
  lines.push(`-- created_by, examiner_user_id, verified_by, and verified_at are null.`);
  lines.push(`-- examinations_verify_chk allows verification only when verified_at and verified_by are both set,`);
  lines.push(`-- so these rows stay clinically filled and unverified. Not for real children.`);
  lines.push(`-- Event ${EVENT1.id} is the synthetic SDN event. If that row already exists, its name is left as-is.`);
  lines.push(`-- Missing stations, classes, groups, and students are inserted. Clinical rows are skipped if already present.`);
  lines.push(`-- Does not grant login access. After an Auth user exists, run supabase/bootstrap/first_admin.sql.`);
  lines.push(`begin;`);
  lines.push(...eventShell(EVENT1, true));
  for (let n = 1; n <= 6; n += 1) {
    lines.push(
      `insert into public.event_classes (id, event_id, name, sort_order) values (${q(classId(EVENT1.id, String(n)))}, ${q(EVENT1.id)}, ${q(String(n))}, ${n}) on conflict (event_id, name) do nothing;`,
    );
  }
  lines.push(...eventShell(EVENT2, true));
  lines.push(
    `insert into public.event_classes (id, event_id, name, sort_order) values (${q(classId(EVENT2.id, "1"))}, ${q(EVENT2.id)}, '1', 1) on conflict (event_id, name) do nothing;`,
  );
  for (const student of students) {
    lines.push(participantSql(EVENT1.id, student, true));
    (["umum", "gigi", "tht", "mata"] as const).forEach((code) => {
      lines.push(...examSql(EVENT1.id, student.id, student.participantNo, code, student.exams[code], true));
    });
  }
  lines.push(participantSql(EVENT2.id, EVENT2_PARTICIPANT, true));
  lines.push(
    ...examSql(EVENT2.id, EVENT2_PARTICIPANT.id, EVENT2_PARTICIPANT.participantNo, "umum", {
      status: "belum_diperiksa",
      outcome: "belum_dinilai",
      normalExplicit: false,
      recommendation: null,
      notDoneReason: null,
      verified: false,
    }, true),
  );
  lines.push(`commit;`);
  return `${lines.join("\n")}\n`;
}

const seedDir = resolve("supabase/seed");
mkdirSync(seedDir, { recursive: true });
writeFileSync(resolve(seedDir, "synthetic.sql"), renderSeedSql());
writeFileSync(resolve(seedDir, "synthetic_hosted.sql"), renderHostedSeedSql());
console.log("wrote supabase/seed/synthetic.sql and supabase/seed/synthetic_hosted.sql");
