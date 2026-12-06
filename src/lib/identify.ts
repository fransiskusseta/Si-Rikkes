export const EXAM_STATIONS = ["umum", "gigi", "tht", "mata"] as const;

export type IdentityNextStep =
  | { kind: "open"; stations: string[]; note: string }
  | { kind: "blocked"; message: string };

/**
 * What happens after "Identitas sesuai".
 * Admin and verifikator may open every post (admin to review or sign, not to type the exam).
 * A station clerk opens only their post. Other roles get an explicit message.
 */
export function identityNextStep(role: string, stationCode: string | null): IdentityNextStep {
  if (role === "petugas") {
    if (!stationCode) {
      return {
        kind: "blocked",
        message: "Akun petugas belum ditugaskan ke pos. Minta penugasan di menu Petugas.",
      };
    }
    return {
      kind: "open",
      stations: [stationCode],
      note: `Buka formulir pos ${stationCode}.`,
    };
  }
  if (role === "admin") {
    return {
      kind: "open",
      stations: [...EXAM_STATIONS],
      note: "Akun admin membuka berkas untuk dilihat atau disahkan. Pilih pos. Pengisian harian dilakukan akun petugas pos.",
    };
  }
  if (role === "verifikator") {
    return {
      kind: "open",
      stations: [...EXAM_STATIONS],
      note: "Pilih pos untuk mengesahkan hasil.",
    };
  }
  if (role === "petugas_cetak") {
    return {
      kind: "open",
      stations: [...EXAM_STATIONS],
      note: "Petugas cetak hanya melihat. Pengisian dilakukan akun pos.",
    };
  }
  if (role === "registrasi") {
    return {
      kind: "blocked",
      message: "Akun registrasi tidak membuka formulir pemeriksaan. Gunakan menu Daftar atau Kartu QR. Penugasan pos ada di menu Petugas.",
    };
  }
  if (role === "koordinator") {
    return {
      kind: "blocked",
      message: "Akun koordinator hanya melihat rekap, tanpa formulir pos.",
    };
  }
  return {
    kind: "blocked",
    message: "Peran ini tidak membuka formulir pemeriksaan. Minta penugasan di menu Petugas.",
  };
}
