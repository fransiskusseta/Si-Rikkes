export const STATION_TITLE: Record<string, string> = {
  umum: "Pemeriksaan umum",
  gigi: "Gigi dan mulut",
  tht: "THT",
  mata: "Mata",
};

export const FINDING_LABEL: Record<string, string> = {
  karies: "Karies",
  karies_berulang: "Karies berulang",
  tambalan: "Tambalan",
  sisa_akar: "Sisa akar",
  fraktur: "Fraktur",
  goyang_patologis: "Gigi goyang",
  resesi_gingiva: "Resesi gingiva",
  kalkulus: "Karang gigi",
  plak: "Plak",
  gingivitis: "Radang gusi",
  abses: "Abses",
  maloklusi: "Maloklusi",
  kelainan_mukosa: "Kelainan mukosa",
  kebersihan_mulut: "Kebersihan mulut",
};

export const RECOMMENDATION_LABEL: Record<string, string> = {
  tidak_perlu_tindak_lanjut: "Tidak perlu tindak lanjut khusus",
  kontrol_rutin: "Kontrol rutin",
  rujukan: "Perlu pemeriksaan atau rujukan sesuai indikasi",
  segera: "Perlu penanganan segera",
};

export const HYGIENE_LABEL: Record<string, string> = {
  baik: "baik",
  sedang: "sedang",
  buruk: "buruk",
};

export const MALOC_LABEL: Record<string, string> = {
  crowding: "gigi berjejal",
  spacing: "gigi renggang",
  anterior_crossbite: "gigitan terbalik depan",
  posterior_crossbite: "gigitan terbalik belakang",
  open_bite: "gigitan terbuka",
  deep_bite: "gigitan dalam",
  lainnya: "lainnya",
};

export const LESION_LABEL: Record<string, string> = {
  ulkus: "ulkus",
  pembengkakan: "pembengkakan",
  lesi_putih: "lesi putih",
  lesi_merah: "lesi merah",
  lainnya: "lainnya",
};

export const ENT_LABEL: Record<string, string> = {
  serumen: "Serumen",
  serumen_sumbatan: "Serumen obsturan",
  kelainan_liang: "Kelainan liang telinga",
  kelainan_membran: "Membran timpani tidak intak",
  membran_sekret: "Membran timpani tidak intak / ada sekret",
  otitis_eksterna: "Otitis eksterna",
  gangguan_pendengaran: "Keluhan gangguan pendengaran",
  visualisasi_tidak_memungkinkan: "Liang telinga tidak dapat divisualisasi",
  kelainan_hidung: "Kelainan hidung",
  rinore: "Rinore",
  deviasi_septum: "Deviasi septum",
  konka_hipertrofi: "Konka hipertrofi",
  polip: "Polip",
  hipertrofi_tonsil: "Tonsil membesar",
  faringitis: "Faringitis",
  lainnya: "Temuan lain",
};

export const EYE_LABEL: Record<string, string> = {
  penurunan_visus: "Penurunan visus",
  dugaan_refraksi: "Dugaan gangguan refraksi",
  strabismus: "Strabismus",
  lainnya: "Temuan lain",
};

export function formatDateId(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split("-");
  const months = [
    "Januari",
    "Februari",
    "Maret",
    "April",
    "Mei",
    "Juni",
    "Juli",
    "Agustus",
    "September",
    "Oktober",
    "November",
    "Desember",
  ];
  return `${Number(day)} ${months[Number(month) - 1]} ${year}`;
}
