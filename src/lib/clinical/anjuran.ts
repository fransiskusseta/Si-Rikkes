export const STATIONS = ["umum", "gigi", "tht", "mata"] as const;
export type AnjuranStation = (typeof STATIONS)[number];
export type AnjuranOutcome = "normal" | "kelainan";

/** Sentences used when the template table is not loaded yet, and the seeded defaults. */
export const ANJURAN_DEFAULTS: Record<AnjuranStation, Record<AnjuranOutcome, string>> = {
  umum: { normal: "Tidak perlu tindak lanjut", kelainan: "Perlu evaluasi sesuai temuan" },
  gigi: { normal: "Tidak perlu tindak lanjut", kelainan: "Rujuk untuk perawatan gigi" },
  tht: { normal: "Tidak perlu tindak lanjut", kelainan: "Rujuk sesuai temuan pemeriksaan THT" },
  mata: { normal: "Tidak perlu tindak lanjut", kelainan: "Konsultasi ke poli mata RSAL dr. Midiyato Suratani" },
};

export interface AnjuranTemplate {
  station_code: AnjuranStation;
  outcome: AnjuranOutcome;
  body: string;
}

export function anjuranFor(
  station: AnjuranStation,
  outcome: AnjuranOutcome,
  templates: AnjuranTemplate[] | null,
): string {
  const found = templates?.find((row) => row.station_code === station && row.outcome === outcome)?.body?.trim();
  return found || ANJURAN_DEFAULTS[station][outcome];
}

/** A required prompt is still open when the clerk has not chosen a value. */
export function stillRequired(answered: boolean): boolean {
  return !answered;
}
