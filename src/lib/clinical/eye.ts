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

export function autoPenurunan(od: string, os: string): { code: "penurunan_visus"; side: "OD" | "OS" }[] {
  const rows: { code: "penurunan_visus"; side: "OD" | "OS" }[] = [];
  if (visusReduced(od)) rows.push({ code: "penurunan_visus", side: "OD" });
  if (visusReduced(os)) rows.push({ code: "penurunan_visus", side: "OS" });
  return rows;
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
