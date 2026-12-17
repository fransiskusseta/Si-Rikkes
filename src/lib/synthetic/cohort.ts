import { createHash } from "node:crypto";
import { assessNutrition } from "../clinical/bmiForAge";
import { bmiOf } from "../clinical/validation";
import {
  computeDentalIndex,
  type FindingCode,
  type Hygiene,
  type Lesion,
  type Malocclusion,
  type Presence,
} from "../clinical/odontogram";
import type { ReportExam, ReportStudent } from "../report/buildReport";

export function stableId(name: string): string {
  const bytes = createHash("sha256").update(`si-rikkes:${name}`).digest().subarray(0, 16);
  const buf = Buffer.from(bytes);
  buf[6] = (buf[6] & 0x0f) | 0x40;
  buf[8] = (buf[8] & 0x3f) | 0x80;
  const hex = buf.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function qrToken(participantNo: string): string {
  return createHash("sha256").update(`qr:${participantNo}`).digest("hex").slice(0, 32);
}

export interface StaffUser {
  key: string;
  id: string;
  email: string;
  fullName: string;
}

function user(key: string, fullName: string): StaffUser {
  return { key, id: stableId(`user:${key}`), email: `${key}@si-rikkes.invalid`, fullName };
}

export const USERS = {
  admin: user("admin", "Admin Sintetik"),
  registrasi: user("registrasi", "Petugas Registrasi Sintetik"),
  umum: user("petugas-umum", "Asisten Umum Sintetik"),
  gigi: user("petugas-gigi", "Asisten Gigi Sintetik"),
  tht: user("petugas-tht", "Asisten THT Sintetik"),
  mata: user("petugas-mata", "Asisten Mata Sintetik"),
  verifikator: user("verifikator", "Dokter Verifikator Sintetik"),
  koordinator: user("koordinator", "Koordinator Sintetik"),
  cetak: user("petugas-cetak", "Petugas Cetak Sintetik"),
  outsider: user("tanpa-akses", "Akun Tanpa Kegiatan"),
  admin2: user("admin-kegiatan-lain", "Admin Kegiatan Lain"),
  petugas2: user("petugas-kegiatan-lain", "Petugas Kegiatan Lain"),
};

export const EVENT1 = {
  id: stableId("event:sdn02"),
  name: "Skrining kesehatan SDN 02 Tanjungpinang Kota",
  activityKind: "sekolah",
  location: "Gedung Kelurahan",
  eventDate: "2026-12-14",
  status: "active",
  institutionName: "Rumkital Dr. Midiyato Suratani",
  schoolName: "SDN 02 Tanjungpinang Kota",
  notes: "Data sintetis untuk uji. Bukan data siswa sebenarnya.",
  createdBy: USERS.admin.id,
};

export const EVENT2 = {
  id: stableId("event:lain"),
  name: "Kegiatan sintetis lain",
  activityKind: "baksos",
  location: "Lokasi uji isolasi",
  eventDate: "2026-12-20",
  status: "active",
  institutionName: "Rumkital Dr. Midiyato Suratani",
  schoolName: null as string | null,
  notes: "Dipakai untuk uji isolasi antar kegiatan.",
  createdBy: USERS.admin2.id,
};

export type StationCode = "umum" | "gigi" | "tht" | "mata";

export interface FindingSeed {
  code: FindingCode;
  location: "gigi" | "sextant" | "anatomis" | "menyeluruh";
  fdi?: number | null;
  sextant?: string | null;
  site?: string | null;
  fillingHasCaries?: boolean | null;
  hygiene?: Hygiene | null;
  malocclusion?: Malocclusion | null;
  lesion?: Lesion | null;
  detail?: string | null;
}

export interface ExamSeed {
  status: "belum_diperiksa" | "dalam_proses" | "selesai" | "tidak_dilakukan";
  outcome: "belum_dinilai" | "normal" | "kelainan" | "tidak_diperiksa";
  normalExplicit: boolean;
  recommendation: string | null;
  notDoneReason: string | null;
  verified: boolean;
  general?: {
    weightKg: number;
    heightCm: number;
    complaint: string;
    physical: string;
    other: string | null;
  };
  dental?: {
    teeth: { fdi: number; presence: string }[];
    findings: FindingSeed[];
    protocolComplete: boolean;
    explicitNormal: boolean;
  };
  ent?: {
    hearingPerformed: boolean;
    hearingMethod: string | null;
    hearingRight: string | null;
    hearingLeft: string | null;
    hearingImpression: "tidak_dilakukan" | "normal" | "kelainan";
    notes: string | null;
    findings: { code: string; side: string; detail: string | null }[];
  };
  eye?: {
    method: string | null;
    distanceM: number | null;
    correction: string | null;
    visusOd: string | null;
    visusOs: string | null;
    refractionPerformed: boolean;
    refractionOd: string | null;
    refractionOs: string | null;
    notes: string | null;
    findings: { code: string; side: string; detail: string | null }[];
  };
}

export interface StudentSeed {
  id: string;
  participantNo: string;
  fullName: string;
  className: string;
  classSort: number;
  groupCode: "A" | "B" | "C" | "D";
  sex: "L" | "P";
  birthDate: string;
  qrToken: string;
  exams: Record<StationCode, ExamSeed>;
}

export function groupFor(classSort: number, seq: number): StudentSeed["groupCode"] {
  if (classSort === 1) return "A";
  if (classSort === 2) return seq <= 13 ? "A" : "B";
  if (classSort === 3) return "B";
  if (classSort === 4) return "C";
  if (classSort === 5) return seq <= 13 ? "C" : "D";
  return "D";
}

function belum(): ExamSeed {
  return {
    status: "belum_diperiksa",
    outcome: "belum_dinilai",
    normalExplicit: false,
    recommendation: null,
    notDoneReason: null,
    verified: false,
  };
}

function normalUmum(weight: number, height: number, verified: boolean): ExamSeed {
  return {
    status: "selesai",
    outcome: "normal",
    normalExplicit: true,
    recommendation: "tidak_perlu_tindak_lanjut",
    notDoneReason: null,
    verified,
    general: {
      weightKg: weight,
      heightCm: height,
      complaint: "Tidak ada keluhan",
      physical: "Keadaan umum tampak baik pada skrining singkat",
      other: null,
    },
  };
}

function normalGigi(verified: boolean): ExamSeed {
  return {
    status: "selesai",
    outcome: "normal",
    normalExplicit: true,
    recommendation: "tidak_perlu_tindak_lanjut",
    notDoneReason: null,
    verified,
    dental: {
      protocolComplete: true,
      explicitNormal: true,
      teeth: [11, 16, 21, 26, 51, 61, 75, 85].map((fdi) => ({ fdi, presence: "ada" })),
      findings: [{ code: "kebersihan_mulut", location: "menyeluruh", hygiene: "baik" }],
    },
  };
}

function normalTht(verified: boolean): ExamSeed {
  return {
    status: "selesai",
    outcome: "normal",
    normalExplicit: true,
    recommendation: "tidak_perlu_tindak_lanjut",
    notDoneReason: null,
    verified,
    ent: {
      hearingPerformed: false,
      hearingMethod: null,
      hearingRight: null,
      hearingLeft: null,
      hearingImpression: "tidak_dilakukan",
      notes: null,
      findings: [],
    },
  };
}

function normalMata(verified: boolean): ExamSeed {
  return {
    status: "selesai",
    outcome: "normal",
    normalExplicit: true,
    recommendation: "tidak_perlu_tindak_lanjut",
    notDoneReason: null,
    verified,
    eye: {
      method: "Snellen",
      distanceM: 6,
      correction: "tanpa_koreksi",
      visusOd: "6/6",
      visusOs: "6/6",
      refractionPerformed: false,
      refractionOd: null,
      refractionOs: null,
      notes: null,
      findings: [],
    },
  };
}

function measures(classSort: number, seq: number): { weight: number; height: number } {
  return {
    weight: 18 + classSort * 2 + (seq % 5),
    height: 108 + classSort * 4 + (seq % 4),
  };
}

const MANY_FINDINGS: FindingSeed[] = [
  { code: "karies", location: "gigi", fdi: 16 },
  { code: "plak", location: "gigi", fdi: 16 },
  { code: "kalkulus", location: "gigi", fdi: 16 },
  { code: "kalkulus", location: "gigi", fdi: 31 },
  { code: "gingivitis", location: "gigi", fdi: 31 },
  { code: "karies", location: "gigi", fdi: 85 },
  { code: "abses", location: "gigi", fdi: 85 },
  { code: "karies", location: "gigi", fdi: 75 },
  { code: "sisa_akar", location: "gigi", fdi: 75 },
  { code: "tambalan", location: "gigi", fdi: 36, fillingHasCaries: false },
  { code: "tambalan", location: "gigi", fdi: 46, fillingHasCaries: true },
  { code: "karies_berulang", location: "gigi", fdi: 46 },
  { code: "kalkulus", location: "sextant", sextant: "S5" },
  { code: "gingivitis", location: "sextant", sextant: "S5" },
  { code: "maloklusi", location: "sextant", sextant: "S2", malocclusion: "crowding" },
  { code: "kelainan_mukosa", location: "anatomis", site: "lidah", lesion: "ulkus" },
  { code: "kebersihan_mulut", location: "menyeluruh", hygiene: "buruk" },
];

function edgeExams(no: string, classSort: number, seq: number): Record<StationCode, ExamSeed> | null {
  const { weight, height } = measures(classSort, seq);
  if (no === "K1-01") return { umum: belum(), gigi: belum(), tht: belum(), mata: belum() };
  if (no === "K1-02") {
    return { umum: normalUmum(weight, height, true), gigi: belum(), tht: belum(), mata: belum() };
  }
  if (no === "K1-04") {
    return {
      umum: belum(),
      gigi: {
        status: "dalam_proses",
        outcome: "belum_dinilai",
        normalExplicit: false,
        recommendation: null,
        notDoneReason: null,
        verified: false,
        dental: {
          protocolComplete: false,
          explicitNormal: false,
          teeth: [{ fdi: 16, presence: "ada" }],
          findings: [{ code: "karies", location: "gigi", fdi: 16 }],
        },
      },
      tht: belum(),
      mata: belum(),
    };
  }
  if (no === "K2-01") {
    return {
      umum: {
        status: "selesai",
        outcome: "kelainan",
        normalExplicit: false,
        recommendation: "segera",
        notDoneReason: null,
        verified: true,
        general: {
          weightKg: 28.4,
          heightCm: 124,
          complaint: "Sakit gigi sejak kemarin",
          physical: "Kesadaran baik, skrining singkat",
          other: "Orang tua diminta membawa ke dokter gigi",
        },
      },
      gigi: {
        status: "selesai",
        outcome: "kelainan",
        normalExplicit: false,
        recommendation: "segera",
        notDoneReason: null,
        verified: true,
        dental: {
          protocolComplete: true,
          explicitNormal: false,
          teeth: [
            { fdi: 16, presence: "ada" },
            { fdi: 31, presence: "ada" },
            { fdi: 85, presence: "ada" },
            { fdi: 75, presence: "ada" },
            { fdi: 36, presence: "ada" },
            { fdi: 46, presence: "ada" },
            { fdi: 54, presence: "hilang_fisiologis" },
            { fdi: 74, presence: "hilang_karies" },
            { fdi: 11, presence: "ada" },
            { fdi: 21, presence: "belum_erupsi" },
          ],
          findings: MANY_FINDINGS,
        },
      },
      tht: {
        status: "selesai",
        outcome: "kelainan",
        normalExplicit: false,
        recommendation: "rujukan",
        notDoneReason: null,
        verified: true,
        ent: {
          hearingPerformed: true,
          hearingMethod: "tes bisik",
          hearingRight: "menurun",
          hearingLeft: "dalam batas pemeriksaan",
          hearingImpression: "kelainan",
          notes: null,
          findings: [
            { code: "serumen_sumbatan", side: "kanan", detail: null },
            { code: "hipertrofi_tonsil", side: "tenggorok", detail: "derajat tidak dinilai formal" },
            { code: "tonsil_t2", side: "kanan", detail: null },
            { code: "tonsil_t4", side: "kiri", detail: null },
          ],
        },
      },
      mata: {
        status: "selesai",
        outcome: "kelainan",
        normalExplicit: false,
        recommendation: "rujukan",
        notDoneReason: null,
        verified: true,
        eye: {
          method: "Snellen",
          distanceM: 6,
          correction: "tanpa_koreksi",
          visusOd: "6/12",
          visusOs: "6/18",
          refractionPerformed: false,
          refractionOd: null,
          refractionOs: null,
          notes: "Tidak ada pembagian kacamata pada kegiatan ini.",
          findings: [{ code: "dugaan_refraksi", side: "bilateral", detail: null }],
        },
      },
    };
  }
  if (no === "K3-01") {
    return {
      umum: {
        status: "selesai",
        outcome: "kelainan",
        normalExplicit: false,
        recommendation: "rujukan",
        notDoneReason: null,
        verified: true,
        general: {
          weightKg: 11.5,
          heightCm: 155,
          complaint: "Pengukuran berat sangat rendah untuk usia sekolah",
          physical: "Perlu konfirmasi alat ukur dan anamnesis",
          other: "Nilai ekstrem yang masih lolos batas simpan. Bukan klasifikasi gizi otomatis.",
        },
      },
      gigi: {
        status: "selesai",
        outcome: "kelainan",
        normalExplicit: false,
        recommendation: "rujukan",
        notDoneReason: null,
        verified: true,
        dental: {
          protocolComplete: true,
          explicitNormal: false,
          teeth: [
            { fdi: 55, presence: "ada" },
            { fdi: 16, presence: "ada" },
          ],
          findings: [
            { code: "karies", location: "gigi", fdi: 55 },
            { code: "kebersihan_mulut", location: "menyeluruh", hygiene: "buruk" },
          ],
        },
      },
      tht: {
        status: "tidak_dilakukan",
        outcome: "tidak_diperiksa",
        normalExplicit: false,
        recommendation: null,
        notDoneReason: "Visualisasi liang telinga tidak memungkinkan dan pemeriksaan ditunda",
        verified: true,
      },
      mata: {
        status: "selesai",
        outcome: "kelainan",
        normalExplicit: false,
        recommendation: "rujukan",
        notDoneReason: null,
        verified: true,
        eye: {
          method: "Snellen",
          distanceM: 6,
          correction: "tanpa_koreksi",
          visusOd: "6/60",
          visusOs: "6/60",
          refractionPerformed: false,
          refractionOd: null,
          refractionOs: null,
          notes: null,
          findings: [{ code: "penurunan_visus", side: "bilateral", detail: null }],
        },
      },
    };
  }
  if (no === "K4-01") {
    return {
      umum: normalUmum(weight, height, true),
      gigi: normalGigi(true),
      tht: normalTht(true),
      mata: normalMata(true),
    };
  }
  if (no === "K5-01") {
    return {
      umum: normalUmum(weight, height, true),
      gigi: {
        status: "selesai",
        outcome: "kelainan",
        normalExplicit: false,
        recommendation: "rujukan",
        notDoneReason: null,
        verified: true,
        dental: {
          protocolComplete: true,
          explicitNormal: true,
          teeth: [
            { fdi: 16, presence: "ada" },
            { fdi: 11, presence: "ada" },
            { fdi: 12, presence: "ada" },
            { fdi: 21, presence: "ada" },
          ],
          findings: [{ code: "karies", location: "gigi", fdi: 16 }],
        },
      },
      tht: normalTht(true),
      mata: normalMata(true),
    };
  }
  if (no === "K6-01") {
    return {
      umum: normalUmum(weight, height, true),
      gigi: normalGigi(true),
      tht: normalTht(true),
      mata: normalMata(true),
    };
  }
  if (no === "K6-25") {
    return {
      umum: belum(),
      gigi: {
        status: "dalam_proses",
        outcome: "belum_dinilai",
        normalExplicit: false,
        recommendation: null,
        notDoneReason: null,
        verified: false,
        dental: {
          protocolComplete: false,
          explicitNormal: false,
          teeth: [{ fdi: 26, presence: "ada" }],
          findings: [],
        },
      },
      tht: belum(),
      mata: belum(),
    };
  }
  return null;
}

function patternExams(index: number, classSort: number, seq: number): Record<StationCode, ExamSeed> {
  const { weight, height } = measures(classSort, seq);
  const pattern = index % 5;
  if (pattern === 0) {
    return {
      umum: normalUmum(weight, height, true),
      gigi: normalGigi(true),
      tht: normalTht(true),
      mata: normalMata(true),
    };
  }
  if (pattern === 1) {
    return {
      umum: {
        status: "selesai",
        outcome: "kelainan",
        normalExplicit: false,
        recommendation: "kontrol_rutin",
        notDoneReason: null,
        verified: false,
        general: {
          weightKg: weight,
          heightCm: height,
          complaint: "Sering mengantuk di kelas",
          physical: "Skrining singkat, tanpa temuan gawat",
          other: null,
        },
      },
      gigi: belum(),
      tht: belum(),
      mata: belum(),
    };
  }
  if (pattern === 2) {
    return {
      umum: normalUmum(weight, height, true),
      gigi: {
        status: "selesai",
        outcome: "kelainan",
        normalExplicit: false,
        recommendation: "rujukan",
        notDoneReason: null,
        verified: true,
        dental: {
          protocolComplete: true,
          explicitNormal: false,
          teeth: [
            { fdi: 16, presence: "ada" },
            { fdi: 11, presence: "ada" },
          ],
          findings: [
            { code: "karies", location: "gigi", fdi: 16 },
            { code: "kebersihan_mulut", location: "menyeluruh", hygiene: "sedang" },
          ],
        },
      },
      tht: normalTht(true),
      mata: normalMata(true),
    };
  }
  if (pattern === 3) {
    return {
      umum: normalUmum(weight, height, true),
      gigi: normalGigi(true),
      tht: {
        status: "tidak_dilakukan",
        outcome: "tidak_diperiksa",
        normalExplicit: false,
        recommendation: null,
        notDoneReason: "Anak tidak kooperatif pada pemeriksaan THT",
        verified: true,
      },
      mata: normalMata(false),
    };
  }
  return {
    umum: normalUmum(weight, height, false),
    gigi: {
      status: "dalam_proses",
      outcome: "belum_dinilai",
      normalExplicit: false,
      recommendation: null,
      notDoneReason: null,
      verified: false,
      dental: {
        protocolComplete: false,
        explicitNormal: false,
        teeth: [{ fdi: 36, presence: "ada" }],
        findings: [{ code: "karies", location: "gigi", fdi: 36 }],
      },
    },
    tht: belum(),
    mata: {
      status: "selesai",
      outcome: "kelainan",
      normalExplicit: false,
      recommendation: "kontrol_rutin",
      notDoneReason: null,
      verified: false,
      eye: {
        method: "Snellen",
        distanceM: 6,
        correction: "tanpa_koreksi",
        visusOd: "6/12",
        visusOs: "6/9",
        refractionPerformed: false,
        refractionOd: null,
        refractionOs: null,
        notes: null,
        findings: [{ code: "penurunan_visus", side: "OD", detail: null }],
      },
    },
  };
}

export function buildStudents(): StudentSeed[] {
  const students: StudentSeed[] = [];
  for (let classSort = 1; classSort <= 6; classSort += 1) {
    for (let seq = 1; seq <= 25; seq += 1) {
      const participantNo = `K${classSort}-${String(seq).padStart(2, "0")}`;
      const index = (classSort - 1) * 25 + (seq - 1);
      const month = ((seq - 1) % 12) + 1;
      const day = ((seq * 3) % 27) + 1;
      const year = 2020 - classSort;
      students.push({
        id: stableId(`participant:${EVENT1.id}:${participantNo}`),
        participantNo,
        fullName: participantNo === "K2-01" ? "Siswa Sintetik Banyak Temuan" : `Siswa Sintetik ${participantNo}`,
        className: String(classSort),
        classSort,
        groupCode: groupFor(classSort, seq),
        sex: seq % 2 === 0 ? "P" : "L",
        birthDate: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
        qrToken: qrToken(participantNo),
        exams: edgeExams(participantNo, classSort, seq) ?? patternExams(index, classSort, seq),
      });
    }
  }
  return students;
}

export const EVENT2_PARTICIPANT = {
  id: stableId("participant:event2:X1-01"),
  participantNo: "X1-01",
  fullName: "Siswa Kegiatan Lain",
  className: "1",
  classSort: 1,
  groupCode: "A" as const,
  sex: "L" as const,
  birthDate: "2018-01-15",
  qrToken: qrToken("X1-01"),
};

export function stationId(eventId: string, code: string): string {
  return stableId(`station:${eventId}:${code}`);
}

export function classId(eventId: string, name: string): string {
  return stableId(`class:${eventId}:${name}`);
}

export function groupId(eventId: string, code: string): string {
  return stableId(`group:${eventId}:${code}`);
}

export function examId(participantNo: string, code: string): string {
  return stableId(`exam:${participantNo}:${code}`);
}

const VERIFIER = "Dokter Verifikator Sintetik";

export function toReportStudent(student: StudentSeed): ReportStudent {
  const codes: StationCode[] = ["umum", "gigi", "tht", "mata"];
  const exams: ReportExam[] = codes.map((code) => {
    const exam = student.exams[code];
    const dental = exam.dental
      ? (() => {
          const index = computeDentalIndex({
            examStatus: exam.status,
            protocolComplete: exam.dental.protocolComplete,
            teeth: exam.dental.teeth.map((tooth) => ({
              fdi: tooth.fdi,
              presence: tooth.presence as Presence,
            })),
            findings: exam.dental.findings,
          });
          return {
            teeth: exam.dental.teeth,
            findings: exam.dental.findings,
            indexStatus: index.status,
            dmft:
              index.status === "lengkap"
                ? { d: index.d ?? 0, m: index.m ?? 0, f: index.f ?? 0, total: index.dmft ?? 0 }
                : null,
            DMFT:
              index.status === "lengkap"
                ? { d: index.D ?? 0, m: index.M ?? 0, f: index.F ?? 0, total: index.DMFT ?? 0 }
                : null,
            indexNote: index.note,
          };
        })()
      : null;
    return {
      code,
      required: true,
      status: exam.status,
      outcome: exam.outcome,
      normalExplicit: exam.normalExplicit,
      verified: exam.verified,
      verifierName: exam.verified ? VERIFIER : null,
      recommendation: exam.recommendation,
      notDoneReason: exam.notDoneReason,
      general: exam.general
        ? (() => {
            const bmi =
              exam.general.weightKg != null && exam.general.heightCm != null
                ? bmiOf(exam.general.weightKg, exam.general.heightCm)
                : null;
            const nutrition = assessNutrition({
              bmi,
              sex: student.sex,
              birthDate: student.birthDate,
              examDate: EVENT1.eventDate,
            });
            return {
              weightKg: exam.general.weightKg,
              heightCm: exam.general.heightCm,
              bmi,
              bmiZ: nutrition.z,
              nutritionLabel: nutrition.label,
              nutritionReason: nutrition.reason,
              complaint: exam.general.complaint,
              physical: exam.general.physical,
              other: exam.general.other,
            };
          })()
        : null,
      dental,
      ent: exam.ent ?? null,
      eye: exam.eye ?? null,
    };
  });
  return {
    participantNo: student.participantNo,
    fullName: student.fullName,
    className: student.className,
    classSort: student.classSort,
    groupCode: student.groupCode,
    sex: student.sex,
    exams,
  };
}

export function cohortSummary(students: StudentSeed[]): {
  total: number;
  byClass: Record<string, number>;
  byGroup: Record<string, number>;
  examinations: number;
} {
  const byClass: Record<string, number> = {};
  const byGroup: Record<string, number> = {};
  let examinations = 0;
  for (const student of students) {
    byClass[student.className] = (byClass[student.className] ?? 0) + 1;
    byGroup[student.groupCode] = (byGroup[student.groupCode] ?? 0) + 1;
    examinations += 4;
  }
  return { total: students.length, byClass, byGroup, examinations };
}
