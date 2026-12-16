/**
 * Odontogram rules. Must stay aligned with
 * public.compute_dental_index and the dental conflict triggers.
 *
 * dmft = gigi sulung, DMFT = gigi permanen.
 * d/D = karies, karies berulang, sisa akar, atau tambalan dengan karies aktif.
 * m/M = hilang karena karies, bukan tanggal fisiologis dan bukan hilang karena sebab lain.
 * f/F = tambalan tanpa karies aktif.
 * Gigi dengan tambalan dan karies aktif dihitung sekali sebagai d/D, bukan juga f/F.
 * Temuan karies, sisa akar, atau tambalan tetap dihitung walaupun status gigi
 * adalah belum erupsi, tanggal, atau hilang karena sebab lain.
 * Indeks definitif jika pemeriksaan selesai, protokol lengkap, dan ada gigi atau temuan gigi.
 */

import { isPrimaryFdi, isValidFdi } from "./fdi";

export type Presence =
  | "ada"
  | "belum_erupsi"
  | "hilang_karies"
  | "hilang_fisiologis"
  | "hilang_lain"
  | "persistensi"
  | "gangguan_erupsi";

export const PRESENCE_LABEL: Record<Presence, string> = {
  ada: "Ada",
  belum_erupsi: "Belum erupsi",
  hilang_karies: "Hilang karena karies",
  hilang_fisiologis: "Tanggal fisiologis",
  hilang_lain: "Hilang, sebab lain",
  persistensi: "Persistensi",
  gangguan_erupsi: "Gangguan erupsi",
};

export type FindingCode =
  | "karies"
  | "karies_berulang"
  | "tambalan"
  | "sisa_akar"
  | "fraktur"
  | "goyang_patologis"
  | "resesi_gingiva"
  | "kalkulus"
  | "plak"
  | "gingivitis"
  | "abses"
  | "maloklusi"
  | "kelainan_mukosa"
  | "kebersihan_mulut";

export type LocationType = "gigi" | "sextant" | "anatomis" | "menyeluruh";

export type Hygiene = "baik" | "sedang" | "buruk";

export type Malocclusion =
  | "crowding"
  | "spacing"
  | "anterior_crossbite"
  | "posterior_crossbite"
  | "open_bite"
  | "deep_bite"
  | "lainnya";

export type Lesion = "ulkus" | "pembengkakan" | "lesi_putih" | "lesi_merah" | "lainnya";

export interface ToothState {
  fdi: number;
  presence: Presence;
}

export interface DentalFinding {
  id: string;
  code: FindingCode;
  location: LocationType;
  fdi?: number | null;
  sextant?: string | null;
  site?: string | null;
  fillingHasCaries?: boolean | null;
  hygiene?: Hygiene | null;
  malocclusion?: Malocclusion | null;
  lesion?: Lesion | null;
  detail?: string | null;
}

export interface ChartState {
  teeth: ToothState[];
  findings: DentalFinding[];
  explicitNormal: boolean;
  protocolComplete: boolean;
  examStatus: "belum_diperiksa" | "dalam_proses" | "selesai" | "tidak_dilakukan";
}

export interface IndexResult {
  status: "tidak_tersedia" | "parsial" | "lengkap";
  d: number | null;
  m: number | null;
  f: number | null;
  dmft: number | null;
  D: number | null;
  M: number | null;
  F: number | null;
  DMFT: number | null;
  note: string;
}

export class ChartError extends Error {
  constructor(
    readonly code: "invalid_shape" | "invalid_fdi" | "tooth_status_conflict" | "duplicate_finding",
    message: string,
  ) {
    super(message);
    this.name = "ChartError";
  }
}

const TOOTH_ONLY = new Set<FindingCode>([
  "karies",
  "karies_berulang",
  "sisa_akar",
  "fraktur",
  "goyang_patologis",
  "resesi_gingiva",
]);

const BLOCKED_PRESENCE = new Set<Presence>([
  "belum_erupsi",
  "hilang_karies",
  "hilang_fisiologis",
  "hilang_lain",
]);

const DECAYED = new Set<FindingCode>(["karies", "karies_berulang", "sisa_akar"]);

const SEXTANT = new Set(["S1", "S2", "S3", "S4", "S5", "S6"]);
const SITES = new Set([
  "mukosa_bibir_atas",
  "mukosa_bibir_bawah",
  "bukal_kanan",
  "bukal_kiri",
  "lidah",
  "dasar_mulut",
  "palatum",
  "gingiva",
]);
const HYGIENE = new Set<Hygiene>(["baik", "sedang", "buruk"]);
const MALOC = new Set<Malocclusion>([
  "crowding",
  "spacing",
  "anterior_crossbite",
  "posterior_crossbite",
  "open_bite",
  "deep_bite",
  "lainnya",
]);
const LESION = new Set<Lesion>(["ulkus", "pembengkakan", "lesi_putih", "lesi_merah", "lainnya"]);

export function emptyChart(): ChartState {
  return {
    teeth: [],
    findings: [],
    explicitNormal: false,
    protocolComplete: false,
    examStatus: "dalam_proses",
  };
}

function clean(finding: Omit<DentalFinding, "id"> & { id?: string }): Omit<DentalFinding, "id"> {
  return {
    code: finding.code,
    location: finding.location,
    fdi: finding.fdi ?? null,
    sextant: finding.sextant ?? null,
    site: finding.site ?? null,
    fillingHasCaries: finding.fillingHasCaries ?? null,
    hygiene: finding.hygiene ?? null,
    malocclusion: finding.malocclusion ?? null,
    lesion: finding.lesion ?? null,
    detail: finding.detail ?? null,
  };
}

export function assertFindingShape(finding: Omit<DentalFinding, "id">): void {
  const f = clean(finding);
  const extrasNull =
    f.fillingHasCaries == null && f.hygiene == null && f.malocclusion == null && f.lesion == null;
  const noPlace = f.fdi == null && f.sextant == null && f.site == null;

  if (f.fdi != null && !isValidFdi(f.fdi)) throw new ChartError("invalid_fdi", "Nomor FDI tidak valid.");
  if (f.sextant != null && !SEXTANT.has(f.sextant)) throw new ChartError("invalid_shape", "Sextant tidak valid.");
  if (f.site != null && !SITES.has(f.site)) throw new ChartError("invalid_shape", "Lokasi anatomis tidak valid.");

  const tooth = f.location === "gigi" && f.fdi != null && f.sextant == null && f.site == null;
  const sext = f.location === "sextant" && f.sextant != null && f.fdi == null && f.site == null;
  const ana = f.location === "anatomis" && f.site != null && f.fdi == null && f.sextant == null;
  const all = f.location === "menyeluruh" && noPlace;

  let ok = false;
  if (TOOTH_ONLY.has(f.code)) ok = tooth && extrasNull;
  else if (f.code === "tambalan") ok = tooth && f.fillingHasCaries != null && f.hygiene == null && f.malocclusion == null && f.lesion == null;
  else if (f.code === "kalkulus" || f.code === "gingivitis") ok = (tooth || sext) && extrasNull;
  else if (f.code === "plak") ok = (tooth || sext || all) && extrasNull;
  else if (f.code === "abses") ok = (tooth || ana) && extrasNull;
  else if (f.code === "maloklusi") {
    ok =
      f.malocclusion != null &&
      MALOC.has(f.malocclusion) &&
      (sext || all) &&
      f.fillingHasCaries == null &&
      f.hygiene == null &&
      f.lesion == null;
  } else if (f.code === "kelainan_mukosa") {
    ok =
      ana &&
      f.lesion != null &&
      LESION.has(f.lesion) &&
      f.fillingHasCaries == null &&
      f.hygiene == null &&
      f.malocclusion == null;
  } else if (f.code === "kebersihan_mulut") {
    ok = all && f.hygiene != null && HYGIENE.has(f.hygiene) && f.fillingHasCaries == null && f.malocclusion == null && f.lesion == null;
  }
  if (!ok) throw new ChartError("invalid_shape", "Kombinasi temuan dan lokasi tidak valid.");
}

/** Stored sextant rows stay in the database. They are not part of the exam, the report, or the outcome. */
export function isSextantRecord(finding: { location?: string | null }): boolean {
  return finding.location === "sextant";
}

export function affectsDentalOutcome(finding: { location?: string | null; code: string; hygiene?: string | null }): boolean {
  if (isSextantRecord(finding)) return false;
  return finding.code !== "kebersihan_mulut" || finding.hygiene !== "baik";
}

/** Simpan derives the pos result. Kebersihan baik is still normal. Anything else recorded, including hilang karena karies, is kelainan. */
export function gigiSaveOutcome(
  findings: { code: string; hygiene?: string | null }[],
  teeth: { presence?: string | null }[],
): "normal" | "kelainan" {
  if (teeth.some((tooth) => tooth.presence === "hilang_karies")) return "kelainan";
  if (findings.some((finding) => finding.code !== "kebersihan_mulut" || (finding.hygiene != null && finding.hygiene !== "baik"))) return "kelainan";
  return "normal";
}

export function findingsConflictWithPresence(presence: Presence, finding: Omit<DentalFinding, "id">): boolean {
  if (finding.location !== "gigi" || finding.fdi == null) return false;
  if (!BLOCKED_PRESENCE.has(presence)) return false;
  return finding.code !== "maloklusi" && finding.code !== "kelainan_mukosa" && finding.code !== "kebersihan_mulut";
}

export function sameFinding(a: Omit<DentalFinding, "id">, b: Omit<DentalFinding, "id">): boolean {
  const x = clean(a);
  const y = clean(b);
  return (
    x.code === y.code &&
    x.location === y.location &&
    x.fdi === y.fdi &&
    x.sextant === y.sextant &&
    x.site === y.site &&
    x.fillingHasCaries === y.fillingHasCaries &&
    x.hygiene === y.hygiene &&
    x.malocclusion === y.malocclusion &&
    x.lesion === y.lesion
  );
}

function nextId(state: ChartState): string {
  return `local-${state.findings.length + 1}-${Math.random().toString(16).slice(2, 8)}`;
}

export function setPresence(state: ChartState, fdi: number, presence: Presence): ChartState {
  if (!isValidFdi(fdi)) throw new ChartError("invalid_fdi", "Nomor FDI tidak valid.");
  const blocking = state.findings.filter((f) => f.fdi === fdi && findingsConflictWithPresence(presence, f));
  if (blocking.length > 0) {
    throw new ChartError("tooth_status_conflict", "Status gigi bertentangan dengan temuan yang sudah ada.");
  }
  const teeth = state.teeth.filter((t) => t.fdi !== fdi);
  teeth.push({ fdi, presence });
  return { ...state, teeth };
}

export function addFinding(state: ChartState, finding: Omit<DentalFinding, "id">, id?: string): ChartState {
  assertFindingShape(finding);
  if (state.findings.some((existing) => sameFinding(existing, finding))) {
    throw new ChartError("duplicate_finding", "Temuan yang sama sudah tercatat.");
  }
  let teeth = state.teeth;
  if (finding.location === "gigi" && finding.fdi != null) {
    const tooth = teeth.find((t) => t.fdi === finding.fdi);
    if (tooth && findingsConflictWithPresence(tooth.presence, finding)) {
      throw new ChartError("tooth_status_conflict", "Gigi ini tidak dapat diberi temuan tersebut.");
    }
    if (!tooth) teeth = [...teeth, { fdi: finding.fdi, presence: "ada" as const }];
  }
  const row: DentalFinding = { ...clean(finding), id: id ?? nextId(state) };
  return { ...state, teeth, findings: [...state.findings, row] };
}

/** One finding code applied to many teeth. Fails entirely if any tooth conflicts or is a duplicate. */
export function addFindingOnTeeth(
  state: ChartState,
  template: Omit<DentalFinding, "id" | "fdi" | "location"> & { code: FindingCode },
  fdis: number[],
): ChartState {
  let next = state;
  const seen = new Set<number>();
  for (const fdi of fdis) {
    if (seen.has(fdi)) throw new ChartError("duplicate_finding", "Nomor gigi dobel dalam satu simpanan.");
    seen.add(fdi);
    next = addFinding(next, { ...template, location: "gigi", fdi });
  }
  return next;
}

export function removeFinding(state: ChartState, id: string): ChartState {
  const findings = state.findings.filter((f) => f.id !== id);
  if (findings.length === state.findings.length) return state;
  return { ...state, findings };
}

export function updateFinding(state: ChartState, id: string, patch: Omit<DentalFinding, "id">): ChartState {
  const current = state.findings.find((f) => f.id === id);
  if (!current) throw new ChartError("invalid_shape", "Temuan tidak ditemukan.");
  const without = removeFinding(state, id);
  try {
    return addFinding(without, patch, id);
  } catch (error) {
    if (error instanceof ChartError) throw error;
    throw error;
  }
}

/**
 * Explicit "gigi yang diperiksa normal".
 * Sets presence ada only where no status exists. Does not delete or change findings or existing status.
 */
export function applyExplicitNormal(state: ChartState, fdis: number[]): ChartState {
  if (fdis.length === 0) throw new ChartError("invalid_shape", "Pilih gigi yang diperiksa.");
  let teeth = [...state.teeth];
  for (const fdi of fdis) {
    if (!isValidFdi(fdi)) throw new ChartError("invalid_fdi", "Nomor FDI tidak valid.");
    if (!teeth.some((t) => t.fdi === fdi)) teeth.push({ fdi, presence: "ada" });
  }
  return { ...state, teeth, explicitNormal: true };
}

export function setOralHygiene(state: ChartState, hygiene: Hygiene): ChartState {
  const findings = state.findings.filter((f) => f.code !== "kebersihan_mulut");
  return addFinding({ ...state, findings }, { code: "kebersihan_mulut", location: "menyeluruh", hygiene });
}

export function isDecayedFinding(finding: Pick<DentalFinding, "code" | "fillingHasCaries">): boolean {
  return DECAYED.has(finding.code) || (finding.code === "tambalan" && finding.fillingHasCaries === true);
}

export function isFilledWithoutCaries(finding: Pick<DentalFinding, "code" | "fillingHasCaries">): boolean {
  return finding.code === "tambalan" && finding.fillingHasCaries === false;
}

export function computeDentalIndex(input: {
  examStatus: ChartState["examStatus"];
  protocolComplete: boolean;
  teeth: ToothState[];
  findings: Pick<DentalFinding, "code" | "fdi" | "fillingHasCaries">[];
}): IndexResult {
  const presence = new Map<number, string | null>();
  for (const tooth of input.teeth) presence.set(tooth.fdi, tooth.presence);
  for (const finding of input.findings) {
    if (finding.fdi != null && !presence.has(finding.fdi)) presence.set(finding.fdi, null);
  }
  const definitive = input.examStatus === "selesai" && input.protocolComplete && presence.size > 0;
  if (!definitive) {
    if (presence.size === 0 && input.findings.length === 0) {
      return blank("tidak_tersedia", "Belum ada pencatatan gigi.");
    }
    return blank("parsial", "Indeks dmft/DMFT tidak dihitung dari odontogram yang belum lengkap.");
  }

  let d = 0;
  let m = 0;
  let f = 0;
  let D = 0;
  let M = 0;
  let F = 0;
  for (const [fdi, toothPresence] of presence) {
    const primary = isPrimaryFdi(fdi);
    const onTooth = input.findings.filter((finding) => finding.fdi === fdi);
    const decayed = onTooth.some(isDecayedFinding);
    const filled = onTooth.some(isFilledWithoutCaries);
    if (decayed) {
      if (primary) d += 1;
      else D += 1;
    } else if (filled) {
      if (primary) f += 1;
      else F += 1;
    } else if (toothPresence === "hilang_karies") {
      if (primary) m += 1;
      else M += 1;
    }
  }
  return {
    status: "lengkap",
    d,
    m,
    f,
    dmft: d + m + f,
    D,
    M,
    F,
    DMFT: D + M + F,
    note: "Sisa akar dihitung sebagai karies (d/D). Angka ini belum statistik resmi sebelum dokter gigi mengonfirmasi kriteria.",
  };
}

function blank(status: "tidak_tersedia" | "parsial", note: string): IndexResult {
  return {
    status,
    d: null,
    m: null,
    f: null,
    dmft: null,
    D: null,
    M: null,
    F: null,
    DMFT: null,
    note,
  };
}

export function indexFromChart(state: ChartState): IndexResult {
  return computeDentalIndex({
    examStatus: state.examStatus,
    protocolComplete: state.protocolComplete,
    teeth: state.teeth,
    findings: state.findings,
  });
}

/** Compact exam-form line. Counts the current chart; no status sentence. */
export function formatExamIndex(
  teeth: { fdi: number; presence: string }[],
  findings: Pick<DentalFinding, "code" | "fdi" | "fillingHasCaries">[],
): { primary: string; permanent: string } {
  const result = computeDentalIndex({
    examStatus: "selesai",
    protocolComplete: true,
    teeth: teeth as ToothState[],
    findings,
  });
  if (result.dmft == null || result.DMFT == null) {
    return { primary: "dmft —", permanent: "DMFT —" };
  }
  return {
    primary: `dmft ${result.dmft} (d${result.d} m${result.m} f${result.f})`,
    permanent: `DMFT ${result.DMFT} (D${result.D} M${result.M} F${result.F})`,
  };
}
