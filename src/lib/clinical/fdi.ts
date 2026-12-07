/** FDI numbering and chart geometry. Screen-left is the patient's right. */

export type Dentition = "permanen" | "sulung";
export type PatientSide = "kanan" | "kiri";

const PERM_POS = [
  "",
  "seri depan",
  "seri samping",
  "taring",
  "geraham kecil pertama",
  "geraham kecil kedua",
  "geraham besar pertama",
  "geraham besar kedua",
  "geraham bungsu",
];

const PRIM_POS = ["", "seri depan", "seri samping", "taring", "geraham pertama", "geraham kedua"];

export function isValidFdi(fdi: number): boolean {
  if (!Number.isInteger(fdi)) return false;
  const quadrant = Math.floor(fdi / 10);
  const tooth = fdi % 10;
  if (quadrant >= 1 && quadrant <= 4) return tooth >= 1 && tooth <= 8;
  if (quadrant >= 5 && quadrant <= 8) return tooth >= 1 && tooth <= 5;
  return false;
}

export function isPrimaryFdi(fdi: number): boolean {
  return isValidFdi(fdi) && fdi >= 51;
}

export function patientSide(fdi: number): PatientSide {
  const quadrant = Math.floor(fdi / 10);
  return quadrant === 1 || quadrant === 4 || quadrant === 5 || quadrant === 8 ? "kanan" : "kiri";
}

export function arch(fdi: number): "atas" | "bawah" {
  const quadrant = Math.floor(fdi / 10);
  return quadrant === 1 || quadrant === 2 || quadrant === 5 || quadrant === 6 ? "atas" : "bawah";
}

export type ToothShape = "incisor" | "canine" | "premolar" | "molar";

/** Incisor, canine, premolar, or molar. Primary teeth have no premolars. */
export function toothShape(fdi: number): ToothShape | null {
  if (!isValidFdi(fdi)) return null;
  const position = fdi % 10;
  if (position <= 2) return "incisor";
  if (position === 3) return "canine";
  if (!isPrimaryFdi(fdi) && (position === 4 || position === 5)) return "premolar";
  return "molar";
}

/** Upper teeth face the biting edge down; lower teeth face it up. */
export function crownDirection(fdi: number): "up" | "down" {
  return arch(fdi) === "atas" ? "down" : "up";
}

/** Upper molars have three roots, lower molars two. Other teeth have one. */
export function rootCount(fdi: number): number | null {
  const shape = toothShape(fdi);
  if (shape == null) return null;
  if (shape !== "molar") return 1;
  return arch(fdi) === "atas" ? 3 : 2;
}

export const WISDOM_FDIS = [18, 28, 38, 48] as const;

export function wisdomToggleLabel(shown: boolean): string {
  return shown ? "Sembunyikan gigi bungsu" : "Tampilkan gigi bungsu (8)";
}

export function wisdomShownInitially(findings: { fdi?: number | null }[]): boolean {
  return findings.some((finding) => finding.fdi != null && (WISDOM_FDIS as readonly number[]).includes(finding.fdi));
}

/** Lay explanation for parents. Includes the FDI number. */
export function toothLayLabel(fdi: number): string {
  if (!isValidFdi(fdi)) return `gigi ${fdi}`;
  const tooth = fdi % 10;
  const primary = isPrimaryFdi(fdi);
  const name = primary ? PRIM_POS[tooth] : PERM_POS[tooth];
  const kind = primary ? "gigi susu" : "gigi tetap";
  return `${kind} ${name} ${arch(fdi)} ${patientSide(fdi)} (${fdi})`;
}

/**
 * Chart rows, viewer's left = patient's right.
 * Upper permanent: 18..11 | 21..28
 * Lower permanent: 48..41 | 31..38
 * Upper primary: 55..51 | 61..65
 * Lower primary: 85..81 | 71..75
 */
export function chartRows(dentition: Dentition): { upper: number[][]; lower: number[][] } {
  if (dentition === "permanen") {
    return {
      upper: [
        [18, 17, 16, 15, 14, 13, 12, 11],
        [21, 22, 23, 24, 25, 26, 27, 28],
      ],
      lower: [
        [48, 47, 46, 45, 44, 43, 42, 41],
        [31, 32, 33, 34, 35, 36, 37, 38],
      ],
    };
  }
  return {
    upper: [
      [55, 54, 53, 52, 51],
      [61, 62, 63, 64, 65],
    ],
    lower: [
      [85, 84, 83, 82, 81],
      [71, 72, 73, 74, 75],
    ],
  };
}

export function archTileRows(dentition: Dentition, showThirdMolars = false): { arch: string; rows: number[][] }[] {
  if (dentition === "sulung") {
    return [
      { arch: "Rahang atas", rows: [[55, 54, 53, 52, 51], [61, 62, 63, 64, 65]] },
      { arch: "Rahang bawah", rows: [[85, 84, 83, 82, 81], [71, 72, 73, 74, 75]] },
    ];
  }
  return [
    {
      arch: "Rahang atas",
      rows: [
        showThirdMolars ? [18, 17, 16, 15, 14, 13, 12, 11] : [17, 16, 15, 14, 13, 12, 11],
        showThirdMolars ? [21, 22, 23, 24, 25, 26, 27, 28] : [21, 22, 23, 24, 25, 26, 27],
      ],
    },
    {
      arch: "Rahang bawah",
      rows: [
        showThirdMolars ? [48, 47, 46, 45, 44, 43, 42, 41] : [47, 46, 45, 44, 43, 42, 41],
        showThirdMolars ? [31, 32, 33, 34, 35, 36, 37, 38] : [31, 32, 33, 34, 35, 36, 37],
      ],
    },
  ];
}

/** Every FDI on the permanent chart, including third molars, and the primary chart. */
export function allChartFdis(): number[] {
  return (["permanen", "sulung"] as const).flatMap((dentition) => {
    const rows = chartRows(dentition);
    return [...rows.upper.flat(), ...rows.lower.flat()];
  });
}

export function toothOnChart(fdi: number, dentition: Dentition): boolean {
  const rows = chartRows(dentition);
  return [...rows.upper, ...rows.lower].some((row) => row.includes(fdi));
}

export const SEXTANTS = [
  { code: "S1", label: "S1 rahang atas kanan" },
  { code: "S2", label: "S2 rahang atas depan" },
  { code: "S3", label: "S3 rahang atas kiri" },
  { code: "S4", label: "S4 rahang bawah kiri" },
  { code: "S5", label: "S5 rahang bawah depan" },
  { code: "S6", label: "S6 rahang bawah kanan" },
] as const;

export type SextantCode = (typeof SEXTANTS)[number]["code"];

export const ANATOMICAL_SITES = [
  { code: "mukosa_bibir_atas", label: "Mukosa bibir atas" },
  { code: "mukosa_bibir_bawah", label: "Mukosa bibir bawah" },
  { code: "bukal_kanan", label: "Bukal kanan" },
  { code: "bukal_kiri", label: "Bukal kiri" },
  { code: "lidah", label: "Lidah" },
  { code: "dasar_mulut", label: "Dasar mulut" },
  { code: "palatum", label: "Palatum" },
  { code: "gingiva", label: "Gingiva" },
] as const;

export type AnatomicalSite = (typeof ANATOMICAL_SITES)[number]["code"];

export function sextantLabel(code: string): string {
  return SEXTANTS.find((s) => s.code === code)?.label ?? code;
}

export function siteLabel(code: string): string {
  return ANATOMICAL_SITES.find((s) => s.code === code)?.label ?? code;
}
