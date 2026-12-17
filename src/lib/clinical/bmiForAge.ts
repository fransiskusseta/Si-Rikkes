import raw from "./who2007BmiLms.json";
import { validateAnthropometry } from "./validation";

/**
 * WHO Growth Reference 2007 BMI-for-age LMS tables, months 61–228.
 * Boys are sex L, girls are sex P. Values are the published expanded table
 * (L to 4 decimals, M to 4, S to 5), not estimated.
 * https://www.who.int/tools/growth-reference-data-for-5to19-years/indicators/bmi-for-age
 */
type LmsFile = {
  citation: string;
  months: number[];
  L: Record<string, [number, number, number]>;
  P: Record<string, [number, number, number]>;
};

const table = raw as unknown as LmsFile;

export const WHO_BMI_LMS_CITATION = table.citation;
export const STATUS_GIZI_HEADING = "Status gizi (IMT/U, Permenkes 2/2020)";
export const NORMAL_OPTION_LABEL = "Normal";
export const KELAINAN_OPTION_LABEL = "Ada kelainan";

export type NutritionCode =
  | "gizi_buruk"
  | "gizi_kurang"
  | "gizi_baik"
  | "gizi_lebih"
  | "obesitas"
  | "tidak_dapat_ditentukan";

export const NUTRITION_LABEL = {
  gizi_buruk: "Gizi buruk (severely thinness)",
  gizi_kurang: "Gizi kurang (thinness)",
  gizi_baik: "Gizi baik (normal)",
  gizi_lebih: "Gizi lebih (overweight)",
  obesitas: "Obesitas (obese)",
} as const;

export interface NutritionResult {
  bmi: number | null;
  z: number | null;
  code: NutritionCode;
  label: string;
  reason: string | null;
}

export function whoLms(sex: "L" | "P", ageMonths: number): { l: number; m: number; s: number } | null {
  if (ageMonths < 61 || ageMonths > 228) return null;
  const row = table[sex][String(ageMonths)];
  if (!row) return null;
  return { l: row[0], m: row[1], s: row[2] };
}

export function whoMonthCount(sex: "L" | "P"): number {
  return Object.keys(table[sex]).length;
}

export function completedMonths(birthDate: string, examDate: string): number | null {
  const birth = dateParts(birthDate);
  const exam = dateParts(examDate);
  if (!birth || !exam) return null;
  let months = (exam.y - birth.y) * 12 + (exam.m - birth.m);
  if (exam.d < birth.d) months -= 1;
  return months;
}

function dateParts(iso: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return { y, m, d };
}

export function roundHalfAway(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.sign(value) * Math.round(Math.abs(value) * factor) / factor;
}

export function formatBmi(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "–";
  return roundHalfAway(value, 1).toFixed(1);
}

export function formatZ(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "–";
  return roundHalfAway(value, 2).toFixed(2);
}

/** Z = ((BMI/M)^L - 1) / (L*S). L = 0 uses ln(BMI/M)/S. */
export function zFromBmi(bmi: number, l: number, m: number, s: number): number {
  if (l === 0) return Math.log(bmi / m) / s;
  return (Math.pow(bmi / m, l) - 1) / (l * s);
}

export function bmiAtZ(z: number, l: number, m: number, s: number): number {
  if (l === 0) return m * Math.exp(s * z);
  return m * Math.pow(1 + l * s * z, 1 / l);
}

function snapBoundary(z: number): number {
  for (const boundary of [-3, -2, 1, 2]) {
    if (Math.abs(z - boundary) < 1e-6) return boundary;
  }
  return z;
}

export function categoryForZ(z: number): Exclude<NutritionCode, "tidak_dapat_ditentukan"> {
  const value = snapBoundary(z);
  if (value < -3) return "gizi_buruk";
  if (value < -2) return "gizi_kurang";
  if (value <= 1) return "gizi_baik";
  if (value <= 2) return "gizi_lebih";
  return "obesitas";
}

export function assessNutrition(input: {
  bmi: number | null;
  sex: string | null | undefined;
  birthDate: string | null | undefined;
  examDate: string | null | undefined;
}): NutritionResult {
  const reasons: string[] = [];
  if (input.bmi == null || !Number.isFinite(input.bmi) || input.bmi <= 0) {
    reasons.push("Berat atau tinggi belum valid.");
  }
  const sex = input.sex === "L" || input.sex === "P" ? input.sex : null;
  if (!sex) reasons.push("Jenis kelamin tidak dicatat.");
  if (!input.birthDate) reasons.push("Tanggal lahir tidak ada.");
  if (!input.examDate) reasons.push("Tanggal kegiatan tidak ada.");
  let months: number | null = null;
  if (input.birthDate && input.examDate) {
    months = completedMonths(input.birthDate, input.examDate);
    if (months == null) reasons.push("Tanggal lahir tidak valid.");
    else if (months < 61) reasons.push("Usia di bawah 61 bulan.");
    else if (months > 228) reasons.push("Usia di atas 228 bulan.");
  }
  const outOfRange = months != null && (months < 61 || months > 228);
  if (reasons.length > 0 || !sex || months == null || outOfRange || input.bmi == null) {
    return {
      bmi: input.bmi,
      z: null,
      code: "tidak_dapat_ditentukan",
      label: "Status gizi tidak dapat ditentukan",
      reason: reasons.join(" "),
    };
  }
  const row = whoLms(sex, months);
  if (!row) {
    return {
      bmi: input.bmi,
      z: null,
      code: "tidak_dapat_ditentukan",
      label: "Status gizi tidak dapat ditentukan",
      reason: "Usia di luar tabel IMT/U 61–228 bulan.",
    };
  }
  const z = zFromBmi(input.bmi, row.l, row.m, row.s);
  const code = categoryForZ(z);
  return { bmi: input.bmi, z: roundHalfAway(z, 2), code, label: NUTRITION_LABEL[code], reason: null };
}

export interface SavedAnthropometry {
  weightKg: number | null;
  heightCm: number | null;
  bmi: number | null;
  bmiZ: number | null;
  label: string | null;
  reason: string | null;
}

export function anthropometryView(input: {
  weightText: string;
  heightText: string;
  sex: string | null;
  birthDate: string | null;
  eventDate: string | null;
  saved: SavedAnthropometry | null;
}): { bmiText: string; zText: string; statusText: string } {
  const weight = parseMeasure(input.weightText);
  const height = parseMeasure(input.heightText);
  const saved = input.saved;
  if (saved && nearly(weight, saved.weightKg) && nearly(height, saved.heightCm) && (saved.label || saved.reason || saved.bmi != null)) {
    return {
      bmiText: formatBmi(saved.bmi),
      zText: formatZ(saved.bmiZ),
      statusText: statusLine(saved.label, saved.reason),
    };
  }
  const check = validateAnthropometry(weight, height);
  const live = assessNutrition({
    bmi: check.bmi,
    sex: input.sex,
    birthDate: input.birthDate,
    examDate: input.eventDate,
  });
  return {
    bmiText: formatBmi(check.bmi),
    zText: formatZ(live.z),
    statusText: live.code === "tidak_dapat_ditentukan" ? statusLine(live.label, live.reason) : live.label,
  };
}

function statusLine(label: string | null, reason: string | null): string {
  if (!label || label === "Status gizi tidak dapat ditentukan") {
    return `Status gizi tidak dapat ditentukan. ${reason ?? ""}`.trim();
  }
  return label;
}

function parseMeasure(text: string): number | null {
  if (text.trim() === "") return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

function nearly(a: number | null, b: number | null): boolean {
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;
  return Math.abs(a - b) < 0.001;
}
