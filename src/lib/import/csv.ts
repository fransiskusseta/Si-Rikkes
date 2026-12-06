import Papa from "papaparse";

export interface ImportRow {
  line: number;
  fullName: string;
  className: string;
  participantNo: string;
  sex: "L" | "P" | "tidak_dicatat";
  birthDate: string | null;
  groupCode: string;
}

export interface ImportIssue {
  line: number;
  message: string;
}

export interface ImportPreview {
  errors: ImportIssue[];
  warnings: ImportIssue[];
  valid: ImportRow[];
  totalDataRows: number;
}

const NO_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parseCsv(text: string): string[][] {
  const parsed = Papa.parse<string[]>(text, { skipEmptyLines: "greedy" });
  return parsed.data.map((row) => row.map((cell) => (cell ?? "").trim()));
}

export function validateImport(
  text: string,
  ctx: { existingNos: Set<string>; classes: Set<string>; groups: Set<string>; today: string },
): ImportPreview {
  const table = parseCsv(text);
  const errors: ImportIssue[] = [];
  const warnings: ImportIssue[] = [];
  if (table.length === 0) {
    return { errors: [{ line: 1, message: "Berkas kosong." }], warnings, valid: [], totalDataRows: 0 };
  }
  const header = table[0].map((cell) => cell.toLowerCase());
  const index = (name: string) => header.indexOf(name);
  for (const required of ["nama", "kelas", "nomor_peserta", "kelompok"]) {
    if (index(required) < 0) errors.push({ line: 1, message: `Kolom wajib tidak ada: ${required}.` });
  }
  if (errors.length > 0) return { errors, warnings, valid: [], totalDataRows: Math.max(0, table.length - 1) };

  const seen = new Set<string>();
  const valid: ImportRow[] = [];
  for (let i = 1; i < table.length; i += 1) {
    const row = table[i];
    const line = i + 1;
    if (row.every((cell) => cell === "")) continue;
    const fullName = row[index("nama")] ?? "";
    const className = row[index("kelas")] ?? "";
    const participantNo = row[index("nomor_peserta")] ?? "";
    const groupCode = (row[index("kelompok")] ?? "").toUpperCase();
    const sexRaw = (index("jenis_kelamin") >= 0 ? row[index("jenis_kelamin")] : "").toUpperCase();
    const birthRaw = index("tanggal_lahir") >= 0 ? row[index("tanggal_lahir")] ?? "" : "";
    let rowOk = true;
    const fail = (message: string) => {
      errors.push({ line, message });
      rowOk = false;
    };
    if (fullName.length < 2 || fullName.length > 120) fail("Nama harus 2–120 karakter.");
    if (!className) fail("Kelas kosong.");
    else if (!ctx.classes.has(className)) fail(`Kelas "${className}" belum dibuat pada kegiatan ini.`);
    if (!NO_RE.test(participantNo)) fail("Nomor peserta tidak valid.");
    else if (seen.has(participantNo)) fail("Nomor peserta dobel di berkas.");
    else if (ctx.existingNos.has(participantNo)) fail("Nomor peserta sudah ada di kegiatan.");
    else seen.add(participantNo);
    if (!ctx.groups.has(groupCode)) fail(`Kelompok "${groupCode}" tidak ada.`);
    let sex: ImportRow["sex"] = "tidak_dicatat";
    if (sexRaw === "" || sexRaw === "TIDAK_DICATAT") sex = "tidak_dicatat";
    else if (sexRaw === "L" || sexRaw === "P") sex = sexRaw;
    else fail("Jenis kelamin harus L, P, atau kosong.");
    let birthDate: string | null = null;
    if (birthRaw) {
      if (!DATE_RE.test(birthRaw) || Number.isNaN(Date.parse(birthRaw))) fail("Tanggal lahir harus YYYY-MM-DD.");
      else if (birthRaw > ctx.today || birthRaw < "1990-01-01") fail("Tanggal lahir di luar batas yang diterima.");
      else birthDate = birthRaw;
    }
    if (rowOk) {
      valid.push({ line, fullName, className, participantNo, sex, birthDate, groupCode });
    }
  }
  if (valid.length === 0 && errors.length === 0) {
    errors.push({ line: 1, message: "Tidak ada baris data." });
  }
  if (valid.length > 500) {
    errors.push({ line: 1, message: "Maksimal 500 baris dalam satu impor." });
  }
  return { errors, warnings, valid, totalDataRows: table.length - 1 };
}
