import type { SaveState } from "../lib/api";

export function SaveNotice({ state, detail }: { state: SaveState; detail?: string }) {
  if (state === "idle") return null;
  const text =
    state === "saving"
      ? "Menyimpan ke server…"
      : state === "saved"
        ? "Tersimpan. Server sudah mengonfirmasi."
        : state === "stale"
          ? "Simpan dibatalkan karena siswa sudah berganti. Periksa ulang sebelum mengulang."
          : detail || "Gagal menyimpan. Data belum masuk.";
  return (
    <p className={`save-banner ${state}`} role={state === "error" || state === "stale" ? "alert" : "status"}>
      {text}
    </p>
  );
}
