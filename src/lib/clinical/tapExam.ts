export type Choice = "unset" | "normal" | "abnormal";
export type HearingChoice = "unset" | "tidak" | "ya";
export type HearingEar = "unset" | "normal" | "curiga_gangguan";
export type TonsilGrade = 0 | 1 | 2 | 3 | 4;

export const TONSIL_GRADES: { grade: TonsilGrade; code: string; label: string; caption: string }[] = [
  { grade: 0, code: "tonsil_t0", label: "T0: dalam fossa", caption: "dalam fossa" },
  { grade: 1, code: "tonsil_t1", label: "T1: <25% orofaring", caption: "<25% orofaring" },
  { grade: 2, code: "tonsil_t2", label: "T2: 25–50% orofaring", caption: "25–50% orofaring" },
  { grade: 3, code: "tonsil_t3", label: "T3: 50–75% orofaring", caption: "50–75% orofaring" },
  { grade: 4, code: "tonsil_t4", label: "T4: >75% orofaring", caption: ">75% orofaring" },
];

export const EAR_CHIPS: { code: string; label: string }[] = [
  { code: "serumen", label: "Serumen" },
  { code: "serumen_sumbatan", label: "Serumen obturan" },
  { code: "otitis_eksterna", label: "Otitis eksterna" },
  { code: "membran_sekret", label: "Membran timpani tidak intak / ada sekret" },
  { code: "visualisasi_tidak_memungkinkan", label: "Liang telinga tidak dapat divisualisasi" },
  { code: "gangguan_pendengaran", label: "Keluhan gangguan pendengaran" },
];

/** Membrane tiles the current database already accepts. `null` is the Normal choice, not a finding row. */
export type MembraneCode = "serumen" | "serumen_sumbatan" | "kelainan_membran" | "membran_sekret" | "visualisasi_tidak_memungkinkan" | null;

export const MEMBRANE_TILES: { code: MembraneCode; label: string; caption: string }[] = [
  { code: null, label: "Normal", caption: "utuh, refleks cahaya ada" },
  { code: "serumen", label: "Serumen", caption: "serumen sebagian" },
  { code: "serumen_sumbatan", label: "Serumen obturan", caption: "membran tertutup" },
  { code: "kelainan_membran", label: "Membran tidak intak", caption: "tidak utuh" },
  { code: "membran_sekret", label: "Sekret", caption: "ada sekret" },
  { code: "visualisasi_tidak_memungkinkan", label: "Tidak dapat dinilai", caption: "tidak terlihat" },
];

export const CANAL_CHIPS = EAR_CHIPS.filter((item) => !MEMBRANE_TILES.some((tile) => tile.code === item.code));

export const NOSE_CHIPS: { code: string; label: string }[] = [
  { code: "rinore", label: "Rinore" },
  { code: "deviasi_septum", label: "Deviasi septum" },
  { code: "konka_hipertrofi", label: "Konka hipertrofi" },
  { code: "polip", label: "Polip" },
  { code: "lainnya", label: "Lainnya" },
];

export function tonsilGradeFromCode(code: string): TonsilGrade | null {
  const found = TONSIL_GRADES.find((item) => item.code === code);
  return found ? found.grade : null;
}

export function tonsilAbnormal(grade: TonsilGrade | null): boolean {
  return grade === 3 || grade === 4;
}

export function tonsilCaption(grade: TonsilGrade): string {
  return TONSIL_GRADES[grade].caption;
}

export interface ThtState {
  ear: { kanan: Choice; kiri: Choice };
  earFindings: { code: string; side: "kanan" | "kiri" }[];
  hearing: HearingChoice;
  method: "" | "tes bisik" | "garpu tala" | "lainnya";
  methodNote: string;
  hear: { kanan: HearingEar; kiri: HearingEar };
  nose: Choice;
  noseFindings: string[];
  tonsil: { kanan: TonsilGrade | null; kiri: TonsilGrade | null };
  throatFindings: string[];
}

export function emptyThtSections(state: ThtState): string[] {
  const empty: string[] = [];
  if (state.ear.kanan === "unset") empty.push("Telinga kanan");
  if (state.ear.kanan === "abnormal" && !state.earFindings.some((item) => item.side === "kanan")) empty.push("Temuan telinga kanan");
  if (state.ear.kiri === "unset") empty.push("Telinga kiri");
  if (state.ear.kiri === "abnormal" && !state.earFindings.some((item) => item.side === "kiri")) empty.push("Temuan telinga kiri");
  if (state.hearing === "unset") empty.push("Pendengaran");
  if (state.hearing === "ya") {
    if (!state.method) empty.push("Metode pendengaran");
    if (state.method === "lainnya" && !state.methodNote.trim()) empty.push("Metode pendengaran");
    if (state.hear.kanan === "unset") empty.push("Pendengaran kanan");
    if (state.hear.kiri === "unset") empty.push("Pendengaran kiri");
  }
  if (state.nose === "unset") empty.push("Hidung");
  if (state.nose === "abnormal" && state.noseFindings.length === 0) empty.push("Temuan hidung");
  if (state.tonsil.kanan == null) empty.push("Tonsil kanan");
  if (state.tonsil.kiri == null) empty.push("Tonsil kiri");
  return empty;
}

export function thtHasKelainan(state: ThtState): boolean {
  if (state.earFindings.length > 0 || state.nose === "abnormal" || state.throatFindings.length > 0) return true;
  if (state.hear.kanan === "curiga_gangguan" || state.hear.kiri === "curiga_gangguan") return true;
  return tonsilAbnormal(state.tonsil.kanan) || tonsilAbnormal(state.tonsil.kiri);
}

/** Untouched sections block a completed status. Hearing that was not done is not recorded as normal. */
export function deriveTht(state: ThtState): { outcome: "normal" | "kelainan" | null; empty: string[] } {
  const empty = emptyThtSections(state);
  if (empty.length > 0) return { outcome: null, empty };
  return { outcome: thtHasKelainan(state) ? "kelainan" : "normal", empty };
}

export function hearingPayload(state: ThtState): {
  hearing_performed: boolean;
  hearing_method: string | null;
  hearing_right: string | null;
  hearing_left: string | null;
  hearing_impression: "tidak_dilakukan" | "normal" | "kelainan";
} | null {
  if (state.hearing === "unset") return null;
  if (state.hearing === "tidak") {
    return {
      hearing_performed: false,
      hearing_method: null,
      hearing_right: null,
      hearing_left: null,
      hearing_impression: "tidak_dilakukan",
    };
  }
  if (!state.method || (state.method === "lainnya" && !state.methodNote.trim())) return null;
  if (state.hear.kanan === "unset" || state.hear.kiri === "unset") return null;
  const method = state.method === "lainnya" ? `lainnya: ${state.methodNote.trim()}` : state.method;
  const impression = state.hear.kanan === "curiga_gangguan" || state.hear.kiri === "curiga_gangguan" ? "kelainan" : "normal";
  return {
    hearing_performed: true,
    hearing_method: method,
    hearing_right: state.hear.kanan,
    hearing_left: state.hear.kiri,
    hearing_impression: impression,
  };
}

export function thtFindings(state: ThtState): { code: string; side: string }[] {
  const rows: { code: string; side: string }[] = [];
  if (state.ear.kanan === "abnormal") {
    for (const item of state.earFindings) if (item.side === "kanan") rows.push(item);
  }
  if (state.ear.kiri === "abnormal") {
    for (const item of state.earFindings) if (item.side === "kiri") rows.push(item);
  }
  if (state.nose === "abnormal") {
    for (const code of state.noseFindings) rows.push({ code, side: "hidung" });
  }
  for (const side of ["kanan", "kiri"] as const) {
    const grade = state.tonsil[side];
    if (grade == null) continue;
    rows.push({ code: TONSIL_GRADES[grade].code, side });
  }
  for (const code of state.throatFindings) rows.push({ code, side: "tenggorok" });
  return rows;
}

export function chipLabel(code: string): string {
  return EAR_CHIPS.find((item) => item.code === code)?.label
    ?? NOSE_CHIPS.find((item) => item.code === code)?.label
    ?? (code === "faringitis" ? "Faringitis" : code === "lainnya" ? "Lainnya" : code);
}

export function thtSummary(state: ThtState): string {
  const parts: string[] = [];
  for (const side of ["kanan", "kiri"] as const) {
    if (state.ear[side] !== "abnormal") continue;
    const labels = state.earFindings.filter((item) => item.side === side).map((item) => chipLabel(item.code));
    if (labels.length) parts.push(`Telinga ${side}: ${labels.join(", ")}`);
  }
  if (state.nose === "abnormal" && state.noseFindings.length) {
    parts.push(`Hidung: ${state.noseFindings.map(chipLabel).join(", ")}`);
  }
  for (const side of ["kanan", "kiri"] as const) {
    const grade = state.tonsil[side];
    if (tonsilAbnormal(grade)) parts.push(`Tonsil ${side}: T${grade}`);
  }
  if (state.throatFindings.length) parts.push(`Tenggorok: ${state.throatFindings.map(chipLabel).join(", ")}`);
  if (state.hear.kanan === "curiga_gangguan" || state.hear.kiri === "curiga_gangguan") {
    parts.push("Pendengaran: curiga gangguan");
  }
  const hearingNote = state.hearing === "tidak" ? "Pendengaran: tidak dilakukan" : "";
  if (parts.length === 0 && emptyThtSections(state).length === 0) {
    return hearingNote ? `Semua bagian normal; ${hearingNote}` : "Semua bagian normal";
  }
  if (hearingNote) parts.push(hearingNote);
  return parts.join("; ");
}

export function suggestAnjuran(state: ThtState): string {
  const notes: string[] = [];
  const ears = state.earFindings.map((item) => item.code);
  if (ears.includes("serumen_sumbatan")) notes.push("Rujuk untuk pembersihan serumen obturan");
  if (ears.includes("otitis_eksterna")) notes.push("Rujuk untuk pengobatan otitis eksterna");
  if (ears.includes("membran_sekret") || ears.includes("kelainan_membran")) notes.push("Rujuk THT, curiga OMA/OMSK");
  if (ears.includes("visualisasi_tidak_memungkinkan")) notes.push("Ulangi pemeriksaan telinga saat liang dapat dilihat");
  if (state.hear.kanan === "curiga_gangguan" || state.hear.kiri === "curiga_gangguan" || ears.includes("gangguan_pendengaran")) {
    notes.push("Rujuk untuk evaluasi pendengaran");
  }
  if (tonsilAbnormal(state.tonsil.kanan) || tonsilAbnormal(state.tonsil.kiri)) notes.push("Rujuk untuk evaluasi tonsil");
  if (state.throatFindings.includes("faringitis")) notes.push("Evaluasi ulang bila keluhan tenggorok berlanjut");
  if (state.noseFindings.some((code) => code === "polip" || code === "deviasi_septum" || code === "konka_hipertrofi")) {
    notes.push("Rujuk THT");
  }
  if (notes.length === 0 && deriveTht(state).outcome === "normal") return "Tidak perlu tindak lanjut";
  return [...new Set(notes)].join(". ");
}

export function formatTonsilReport(side: string, code: string): string | null {
  const grade = tonsilGradeFromCode(code);
  if (grade == null) return null;
  const where = side === "kanan" || side === "kiri" ? side : "tidak disebut sisi";
  return `Tonsil ${where}: T${grade} (${tonsilCaption(grade)})`;
}

export function formatHearingSide(value: string | null): string {
  if (!value) return "–";
  if (value === "normal") return "normal";
  if (value === "curiga_gangguan") return "curiga gangguan";
  return value;
}

export function deriveSimple(input: { sections: { name: string; choice: Choice }[]; abnormal: boolean }): { outcome: "normal" | "kelainan" | null; empty: string[] } {
  const empty = input.sections.filter((section) => section.choice === "unset").map((section) => section.name);
  if (empty.length > 0) return { outcome: null, empty };
  return { outcome: input.abnormal || input.sections.some((section) => section.choice === "abnormal") ? "kelainan" : "normal", empty };
}
