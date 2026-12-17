/** Mata station chips. Stored visus strings stay inside the values the database already accepts, plus 4/60. */

export const VISUS_MAIN = ["6/6", "6/9", "6/12", "6/18", "6/24", "6/36", "6/60"] as const;

export const VISUS_LOW: { value: string; label: string }[] = [
  { value: "5/60", label: "5/60" },
  { value: "4/60", label: "4/60" },
  { value: "3/60", label: "3/60" },
  { value: "2/60", label: "2/60" },
  { value: "1/60", label: "1/60" },
  { value: "CF", label: "Hitung jari" },
  { value: "HM", label: "1/300 (goyangan tangan)" },
  { value: "LP", label: "1/~ (persepsi cahaya)" },
];

export const EYE_METHODS = ["Snellen", "Tumbling E", "Kartu gambar"] as const;

export const CORRECTION_OPTIONS: { value: string; label: string }[] = [
  { value: "tanpa_koreksi", label: "Tanpa koreksi" },
  { value: "kacamata", label: "Kacamata" },
  { value: "lensa_kontak", label: "Lensa kontak" },
  { value: "kacamata_tidak_dibawa", label: "Punya kacamata, tidak dibawa" },
];

/** Older rows stored dengan_koreksi. Keep that label; do not rewrite the row. */
export function correctionLabel(value: string | null | undefined): string {
  if (!value) return "";
  if (value === "dengan_koreksi") return "Dengan koreksi";
  return CORRECTION_OPTIONS.find((item) => item.value === value)?.label ?? value;
}

const LOW_VALUES = new Set(VISUS_LOW.map((item) => item.value));

export function isLowVisus(value: string): boolean {
  return LOW_VALUES.has(value.trim());
}

export function visusLabel(value: string): string {
  return VISUS_LOW.find((item) => item.value === value)?.label ?? value;
}

/** True when acuity is worse than 6/6. 6/5 and better stay clear. */
export function visusReduced(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed === "6/6") return false;
  const fraction = /^(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/.exec(trimmed);
  if (fraction) return Number(fraction[1]) / Number(fraction[2]) < 1;
  return isLowVisus(trimmed) || trimmed === "NLP";
}

export type EyeSide = "OD" | "OS" | "bilateral";
export type StrabismusChoice = "unset" | "tidak" | "ada";

export function autoPenurunan(od: string, os: string): { code: "penurunan_visus"; side: "OD" | "OS" }[] {
  const rows: { code: "penurunan_visus"; side: "OD" | "OS" }[] = [];
  if (visusReduced(od)) rows.push({ code: "penurunan_visus", side: "OD" });
  if (visusReduced(os)) rows.push({ code: "penurunan_visus", side: "OS" });
  return rows;
}

/** Findings implied by visus and the strabismus answer. Dugaan refraksi follows the same eyes as penurunan visus. */
export function eyeAutoFindings(
  od: string,
  os: string,
  strabismus: StrabismusChoice,
): { code: "penurunan_visus" | "dugaan_refraksi" | "strabismus"; side: EyeSide }[] {
  const rows: { code: "penurunan_visus" | "dugaan_refraksi" | "strabismus"; side: EyeSide }[] = [...autoPenurunan(od, os)];
  const right = visusReduced(od);
  const left = visusReduced(os);
  if (right && left) rows.push({ code: "dugaan_refraksi", side: "bilateral" });
  else if (right) rows.push({ code: "dugaan_refraksi", side: "OD" });
  else if (left) rows.push({ code: "dugaan_refraksi", side: "OS" });
  if (strabismus === "ada") rows.push({ code: "strabismus", side: "bilateral" });
  return rows;
}

export function initialStrabismus(status: string, findings: { code: string }[]): StrabismusChoice {
  if (findings.some((finding) => finding.code === "strabismus")) return "ada";
  if (status === "selesai") return "tidak";
  return "unset";
}

/** Normal only when both eyes are recorded, strabismus is answered, and nothing is abnormal. */
export function eyeConclusion(od: string, os: string, strabismus: StrabismusChoice): string {
  const findings = eyeAutoFindings(od, os, strabismus);
  if (findings.length === 0) {
    if (od.trim() && os.trim() && strabismus === "tidak") return "Normal";
    return "";
  }
  return eyeSummary(findings);
}

export function eyeFindingLabel(code: string, side: string): string {
  const where = side === "OD" ? "mata kanan" : side === "OS" ? "mata kiri" : side === "bilateral" ? "kedua mata" : side;
  if (code === "penurunan_visus" && side === "OD") return "Penurunan visus kanan";
  if (code === "penurunan_visus" && side === "OS") return "Penurunan visus kiri";
  if (code === "penurunan_visus") return `Penurunan visus, ${where}`;
  if (code === "dugaan_refraksi") return `Dugaan kelainan refraksi, ${where}`;
  if (code === "strabismus") return `Strabismus, ${where}`;
  if (code === "lainnya") return `Temuan lain, ${where}`;
  return `${code}, ${where}`;
}

export function eyeSummary(findings: { code: string; side: string }[]): string {
  return findings.map((finding) => eyeFindingLabel(finding.code, finding.side)).join("; ");
}
