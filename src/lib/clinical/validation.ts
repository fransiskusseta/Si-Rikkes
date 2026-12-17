/** Screening validation. BMI is a number only — no adult or pediatric nutrition class. */

const VISUS_RE = /^(?:6|5)\/(?:3|4|5|6|7\.5|9|12|18|24|36|48|60|120)$/;
const VISUS_TOKENS = new Set(["CF", "HM", "LP", "NLP", "1/60", "2/60", "3/60", "4/60"]);

export interface AnthropometryResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  bmi: number | null;
}

export function bmiOf(weightKg: number, heightCm: number): number {
  return Math.round((weightKg / (heightCm / 100) ** 2) * 100) / 100;
}

export function validateAnthropometry(weightKg: number | null, heightCm: number | null): AnthropometryResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (weightKg != null && !(weightKg > 2 && weightKg < 200)) {
    errors.push("Berat di luar batas yang dapat disimpan (lebih dari 2 kg dan kurang dari 200 kg).");
  }
  if (heightCm != null && !(heightCm > 40 && heightCm < 220)) {
    errors.push("Tinggi di luar batas yang dapat disimpan (lebih dari 40 cm dan kurang dari 220 cm).");
  }
  if (weightKg != null && weightKg > 2 && weightKg < 200 && (weightKg < 12 || weightKg > 80)) {
    warnings.push("Berat ekstrem untuk skrining SD. Periksa ulang alat ukur sebelum menyimpan.");
  }
  if (heightCm != null && heightCm > 40 && heightCm < 220 && (heightCm < 90 || heightCm > 180)) {
    warnings.push("Tinggi ekstrem untuk skrining SD. Periksa ulang alat ukur sebelum menyimpan.");
  }
  const bmi =
    weightKg != null && heightCm != null && errors.length === 0 ? bmiOf(weightKg, heightCm) : null;
  return { ok: errors.length === 0, errors, warnings, bmi };
}

export function isValidVisus(value: string): boolean {
  const trimmed = value.trim();
  return VISUS_RE.test(trimmed) || VISUS_TOKENS.has(trimmed);
}

export function hearingCanBeMarkedNormal(input: {
  performed: boolean;
  method: string | null;
  right: string | null;
  left: string | null;
}): boolean {
  return Boolean(input.performed && input.method?.trim() && input.right?.trim() && input.left?.trim());
}

/** A station counts as normal only when a clinician explicitly completed it as normal. */
export function countsAsNormal(input: {
  status: string;
  outcome: string | null;
  normalExplicit: boolean;
}): boolean {
  return input.status === "selesai" && input.outcome === "normal" && input.normalExplicit === true;
}

export function isUnexamined(status: string | null | undefined): boolean {
  return status == null || status === "belum_diperiksa" || status === "tidak_ada_baris";
}
