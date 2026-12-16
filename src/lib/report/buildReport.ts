import { sextantLabel, siteLabel, toothLayLabel } from "../clinical/fdi";
import type { StationCode } from "../clinical/merge";
import { formatBmi, formatZ, STATUS_GIZI_HEADING } from "../clinical/bmiForAge";
import { correctionLabel } from "../clinical/eye";
import { formatHearingSide, formatTonsilReport } from "../clinical/tapExam";
import { countsAsNormal } from "../clinical/validation";
import {
  ENT_LABEL,
  EYE_LABEL,
  FINDING_LABEL,
  HYGIENE_LABEL,
  LESION_LABEL,
  MALOC_LABEL,
  RECOMMENDATION_LABEL,
  STATION_TITLE,
} from "./labels";

export interface ReportEvent {
  name: string;
  eventDate: string;
  location: string;
  institutionName: string;
  schoolName: string | null;
}

export interface ReportTooth {
  fdi: number;
  presence: string;
}

export interface ReportDentalFinding {
  code: string;
  location: string;
  fdi?: number | null;
  sextant?: string | null;
  site?: string | null;
  fillingHasCaries?: boolean | null;
  hygiene?: string | null;
  malocclusion?: string | null;
  lesion?: string | null;
  detail?: string | null;
}

export interface ReportExam {
  code: StationCode;
  required: boolean;
  status: "belum_diperiksa" | "dalam_proses" | "selesai" | "tidak_dilakukan" | "tidak_ada_baris";
  outcome: "belum_dinilai" | "normal" | "kelainan" | "tidak_diperiksa" | null;
  normalExplicit: boolean;
  verified: boolean;
  verifierName: string | null;
  recommendation: string | null;
  anjuranText?: string | null;
  notDoneReason: string | null;
  general?: {
    weightKg: number | null;
    heightCm: number | null;
    bmi: number | null;
    bmiZ?: number | null;
    nutritionLabel?: string | null;
    nutritionReason?: string | null;
    complaint: string | null;
    physical: string | null;
    other: string | null;
    sectionChoices?: Record<string, string> | null;
  } | null;
  dental?: {
    teeth: ReportTooth[];
    findings: ReportDentalFinding[];
    indexStatus: "tidak_tersedia" | "parsial" | "lengkap";
    dmft: { d: number; m: number; f: number; total: number } | null;
    DMFT: { d: number; m: number; f: number; total: number } | null;
    indexNote: string | null;
  } | null;
  ent?: {
    hearingPerformed: boolean;
    hearingMethod: string | null;
    hearingRight: string | null;
    hearingLeft: string | null;
    hearingImpression: "tidak_dilakukan" | "normal" | "kelainan";
    notes: string | null;
    findings: { code: string; side: string; detail: string | null }[];
  } | null;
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
  } | null;
}

export interface ReportStudent {
  participantNo: string;
  fullName: string;
  className: string;
  classSort: number;
  groupCode: string;
  sex: string;
  exams: ReportExam[];
}

export interface ReportSection {
  code: StationCode;
  title: string;
  /** Visible status. The word Normal is used only for an explicit, verified normal result. */
  stateLabel: string;
  lines: string[];
  chartHtml?: string;
}

export interface ReportSheet {
  participantNo: string;
  fullName: string;
  className: string;
  classSort: number;
  groupCode: string;
  continued: boolean;
  sections: ReportSection[];
  showDisclaimer: boolean;
}

export interface BuiltReport {
  student: ReportStudent;
  sheets: ReportSheet[];
}

const PRESENCE_LABEL: Record<string, string> = {
  ada: "ada",
  belum_erupsi: "belum erupsi",
  hilang_karies: "hilang karena karies",
  hilang_fisiologis: "tanggal fisiologis",
  hilang_lain: "hilang karena sebab lain",
  persistensi: "persistensi",
  gangguan_erupsi: "gangguan erupsi",
};

export function sortStudents<T extends { classSort: number; participantNo: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => a.classSort - b.classSort || a.participantNo.localeCompare(b.participantNo, "en"));
}

function stateLabel(exam: ReportExam): string {
  if (exam.status === "belum_diperiksa" || exam.status === "tidak_ada_baris") return "Belum diperiksa";
  if (exam.status === "dalam_proses") return "Pemeriksaan belum selesai";
  if (exam.status === "tidak_dilakukan") return "Tidak dilakukan";
  if (!exam.verified) return "Menunggu pengesahan";
  if (exam.code === "umum" && exam.verified && (exam.status === "selesai")) {
    const sections = exam.general?.sectionChoices;
    const explicitFinding = sections?.keluhan === "abnormal" || sections?.fisik === "abnormal";
    if (explicitFinding) return "Ada temuan";
    if (sections?.keluhan === "normal" || sections?.fisik === "normal" || exam.outcome === "kelainan" || countsAsNormal(exam)) return "Normal";
  }
  if (countsAsNormal(exam)) {
    if (exam.code === "tht" && exam.ent && exam.ent.hearingImpression !== "normal") {
      return "Bagian yang diperiksa: normal";
    }
    return "Normal";
  }
  if (exam.status === "selesai" && exam.outcome === "kelainan") return "Ada temuan";
  return "Belum dinilai";
}

function dentalLine(finding: ReportDentalFinding): string {
  const name = FINDING_LABEL[finding.code] ?? finding.code;
  if (finding.code === "tambalan") {
    const caries = finding.fillingHasCaries ? "dengan karies aktif" : "tanpa karies aktif";
    return `${name} (${caries}) pada ${toothLayLabel(finding.fdi ?? 0)}`;
  }
  if (finding.code === "kebersihan_mulut") {
    return `Kebersihan mulut: ${HYGIENE_LABEL[finding.hygiene ?? ""] ?? finding.hygiene}`;
  }
  if (finding.code === "maloklusi") {
    const where = finding.sextant ? sextantLabel(finding.sextant) : "menyeluruh";
    return `Maloklusi (${MALOC_LABEL[finding.malocclusion ?? ""] ?? finding.malocclusion}) pada ${where}`;
  }
  if (finding.code === "kelainan_mukosa") {
    return `Kelainan mukosa (${LESION_LABEL[finding.lesion ?? ""] ?? finding.lesion}) di ${siteLabel(finding.site ?? "")}`;
  }
  if (finding.location === "gigi" && finding.fdi != null) return `${name} pada ${toothLayLabel(finding.fdi)}`;
  if (finding.location === "sextant" && finding.sextant) return `${name} pada ${sextantLabel(finding.sextant)}`;
  if (finding.location === "anatomis" && finding.site) return `${name} di ${siteLabel(finding.site)}`;
  if (finding.location === "menyeluruh") return `${name} (menyeluruh)`;
  return name;
}

function sectionLines(exam: ReportExam): string[] {
  if (exam.status === "belum_diperiksa" || exam.status === "tidak_ada_baris") {
    return ["Pos ini belum diperiksa."];
  }
  if (exam.status === "dalam_proses") {
    return ["Pemeriksaan belum selesai. Hasil belum dapat disimpulkan."];
  }
  if (exam.status === "tidak_dilakukan") {
    return [`Tidak dilakukan. Alasan: ${exam.notDoneReason ?? "tidak dicatat"}.`];
  }
  if (!exam.verified) {
    return ["Hasil sudah diisi tetapi belum disahkan. Jangan disimpulkan sebelum pengesahan."];
  }

  const lines: string[] = [];
  if (exam.code === "umum" && exam.general) {
    const g = exam.general;
    if (g.weightKg != null) lines.push(`Berat badan: ${g.weightKg} kg`);
    if (g.heightCm != null) lines.push(`Tinggi badan: ${g.heightCm} cm`);
    lines.push(`BMI: ${formatBmi(g.bmi)} kg/m²`);
    if (g.nutritionLabel && g.nutritionLabel !== "Status gizi tidak dapat ditentukan") {
      lines.push(`${STATUS_GIZI_HEADING}: ${g.nutritionLabel}`);
      lines.push(`z IMT/U: ${formatZ(g.bmiZ)}`);
    } else {
      const reason = g.nutritionReason ? ` ${g.nutritionReason}` : "";
      lines.push(`${STATUS_GIZI_HEADING}: Status gizi tidak dapat ditentukan.${reason}`);
    }
    if (g.complaint) lines.push(`Keluhan: ${g.complaint}`);
    if (g.physical) lines.push(`Pemeriksaan fisik: ${g.physical}`);
    if (g.other) lines.push(`Temuan lain: ${g.other}`);
  }
  if (exam.code === "gigi" && exam.dental) {
    const missing = exam.dental.teeth.filter((tooth) => tooth.presence !== "ada");
    for (const tooth of missing) {
      lines.push(`${toothLayLabel(tooth.fdi)}: ${PRESENCE_LABEL[tooth.presence] ?? tooth.presence}`);
    }
    const visibleFindings = exam.dental.findings.filter((finding) => finding.location !== "sextant");
    if (visibleFindings.length === 0) lines.push("Tidak ada temuan gigi yang dicatat.");
    for (const finding of visibleFindings) lines.push(dentalLine(finding));
    if (exam.dental.indexStatus === "lengkap" && exam.dental.dmft && exam.dental.DMFT) {
      lines.push(
        `dmft (gigi susu): d=${exam.dental.dmft.d} m=${exam.dental.dmft.m} f=${exam.dental.dmft.f} jumlah=${exam.dental.dmft.total}`,
      );
      lines.push(
        `DMFT (gigi tetap): D=${exam.dental.DMFT.d} M=${exam.dental.DMFT.m} F=${exam.dental.DMFT.f} jumlah=${exam.dental.DMFT.total}`,
      );
    } else if (exam.dental.indexStatus === "parsial") {
      lines.push("Indeks dmft/DMFT: tidak tersedia (pemeriksaan gigi parsial).");
    } else {
      lines.push("Indeks dmft/DMFT: tidak tersedia.");
    }
    if (exam.dental.indexNote) lines.push(exam.dental.indexNote);
  }
  if (exam.code === "tht" && exam.ent) {
    const hearing = exam.ent;
    if (!hearing.hearingPerformed || hearing.hearingImpression === "tidak_dilakukan") {
      lines.push("Pendengaran: Tidak dilakukan.");
    } else if (hearing.hearingImpression === "normal") {
      lines.push(
        `Pendengaran (${hearing.hearingMethod}): Normal. Kanan ${formatHearingSide(hearing.hearingRight)}. Kiri ${formatHearingSide(hearing.hearingLeft)}.`,
      );
    } else {
      lines.push(
        `Pendengaran (${hearing.hearingMethod ?? "metode tercatat"}): curiga gangguan. Kanan ${formatHearingSide(hearing.hearingRight)}. Kiri ${formatHearingSide(hearing.hearingLeft)}.`,
      );
    }
    for (const finding of hearing.findings) {
      const tonsil = formatTonsilReport(finding.side, finding.code);
      if (tonsil) {
        lines.push(tonsil);
        continue;
      }
      const label = ENT_LABEL[finding.code] ?? finding.code;
      const side = finding.side === "kanan" || finding.side === "kiri" ? finding.side : finding.side;
      lines.push(`${label} (${side})${finding.detail ? `: ${finding.detail}` : ""}`);
    }
    if (hearing.notes) lines.push(hearing.notes);
    if (hearing.findings.length === 0 && hearing.hearingImpression !== "kelainan") {
      lines.push("Tidak ada kelainan yang dicatat pada bagian THT yang diperiksa.");
    }
  }
  if (exam.code === "mata" && exam.eye) {
    const eye = exam.eye;
    lines.push(`Visus OD (kanan): ${eye.visusOd ?? "tidak dicatat"}`);
    lines.push(`Visus OS (kiri): ${eye.visusOs ?? "tidak dicatat"}`);
    if (eye.method) lines.push(`Metode: ${eye.method}${eye.distanceM ? `, jarak ${eye.distanceM} m` : ""}`);
    if (eye.correction) lines.push(`Koreksi: ${correctionLabel(eye.correction)}`);
    if (!eye.refractionPerformed) lines.push("Pemeriksaan refraksi: tidak dilakukan.");
    else lines.push(`Refraksi OD ${eye.refractionOd ?? "-"}, OS ${eye.refractionOs ?? "-"}.`);
    for (const finding of eye.findings) {
      lines.push(`${EYE_LABEL[finding.code] ?? finding.code} (${finding.side})${finding.detail ? `: ${finding.detail}` : ""}`);
    }
    const glasses = "Tidak ada program pembagian kacamata pada kegiatan ini.";
    if (eye.notes && /kacamata/i.test(eye.notes)) lines.push(eye.notes);
    else {
      lines.push(glasses);
      if (eye.notes) lines.push(eye.notes);
    }
  }
  if (exam.anjuranText) lines.push(`Anjuran: ${exam.anjuranText}`);
  else if (exam.recommendation) {
    lines.push(`Anjuran: ${RECOMMENDATION_LABEL[exam.recommendation] ?? exam.recommendation}`);
  }
  if (exam.verifierName) lines.push(`Disahkan: ${exam.verifierName}`);
  if (lines.length === 0) lines.push("Tidak ada rincian tambahan.");
  return lines;
}

export function buildSections(exams: ReportExam[]): ReportSection[] {
  const order: StationCode[] = ["umum", "gigi", "tht", "mata"];
  return order.map((code) => {
    const exam = exams.find((item) => item.code === code) ?? {
      code,
      required: true,
      status: "tidak_ada_baris" as const,
      outcome: null,
      normalExplicit: false,
      verified: false,
      verifierName: null,
      recommendation: null,
      notDoneReason: null,
    };
    return {
      code,
      title: STATION_TITLE[code],
      stateLabel: stateLabel(exam),
      lines: sectionLines(exam),
      chartHtml: code === "gigi" ? miniOdontogram(exam) : undefined,
    };
  });
}

function toothIndexLetter(fdi: number, exam: ReportExam): string | null {
  const findings = exam.dental?.findings.filter((finding) => finding.fdi === fdi) ?? [];
  const presence = exam.dental?.teeth.find((tooth) => tooth.fdi === fdi)?.presence;
  const primary = fdi >= 51;
  const decayed = findings.some((finding) =>
    finding.code === "karies" || finding.code === "karies_berulang" || finding.code === "sisa_akar"
    || (finding.code === "tambalan" && finding.fillingHasCaries !== false));
  const filled = findings.some((finding) => finding.code === "tambalan" && finding.fillingHasCaries === false);
  if (decayed) return primary ? "d" : "D";
  if (filled) return primary ? "f" : "F";
  if (presence === "hilang_karies") return primary ? "m" : "M";
  return null;
}

function miniOdontogram(exam: ReportExam): string | undefined {
  const teeth = exam.dental?.teeth ?? [];
  const findings = exam.dental?.findings ?? [];
  if (teeth.length === 0 && findings.length === 0) return undefined;
  const cell = (id: number) => {
    const letter = toothIndexLetter(id, exam);
    return `<span class="${letter ? "bad" : ""}">${id}${letter ? `<b>${letter}</b>` : ""}</span>`;
  };
  const row = (ids: number[]) => `<div class="arch">${ids.map(cell).join("")}</div>`;
  const hasPrimary = [...teeth, ...findings].some((item) => item.fdi != null && item.fdi >= 51);
  const permanent = `${row([18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28])}${row([48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38])}`;
  const primary = hasPrimary
    ? `<p class="chart-label">Gigi susu</p>${row([55, 54, 53, 52, 51, 61, 62, 63, 64, 65])}${row([85, 84, 83, 82, 81, 71, 72, 73, 74, 75])}`
    : "";
  return `<div class="mini-chart" aria-label="Odontogram"><p class="chart-label">Gigi tetap</p>${permanent}${primary}<p class="legend">D/d karies · F/f tambalan · M/m hilang karena karies</p></div>`;
}

function sectionCost(section: ReportSection): number {
  const chart = section.chartHtml ? (section.chartHtml.includes("Gigi susu") ? 6 : 4) : 0;
  return 2 + section.lines.length + chart;
}

/** About one A4 page at 9pt with the report header. Sections stay whole and in order. */
const PAGE_LINES = 74;

function estimateLines(sections: ReportSection[]): number {
  return 8 + sections.reduce((sum, section) => sum + sectionCost(section), 0);
}

/** Keep Umum, Gigi, THT, and Mata together. A later page continues in that order. */
export function paginateStudent(student: ReportStudent): ReportSheet[] {
  const sections = buildSections(student.exams);
  const base = {
    participantNo: student.participantNo,
    fullName: student.fullName,
    className: student.className,
    classSort: student.classSort,
    groupCode: student.groupCode,
  };
  if (estimateLines(sections) <= PAGE_LINES) {
    return [{ ...base, continued: false, sections, showDisclaimer: true }];
  }
  const pages: ReportSection[][] = [];
  let current: ReportSection[] = [];
  let used = 8;
  for (const section of sections) {
    const cost = sectionCost(section);
    if (current.length > 0 && used + cost > PAGE_LINES) {
      pages.push(current);
      current = [];
      used = 6;
    }
    current.push(section);
    used += cost;
  }
  if (current.length > 0) pages.push(current);
  return pages.map((page, index) => ({
    ...base,
    continued: index > 0,
    showDisclaimer: index === pages.length - 1,
    sections: page,
  }));
}

export function buildReports(eventStudents: ReportStudent[]): BuiltReport[] {
  return sortStudents(eventStudents).map((student) => ({
    student,
    sheets: paginateStudent(student),
  }));
}
