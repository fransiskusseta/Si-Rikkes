export function verifyAction(exam: { status: string; verified_at: string | null }): { enabled: boolean; reason: string | null } {
  if (exam.verified_at) return { enabled: false, reason: "Sudah disahkan" };
  if (exam.status !== "selesai" && exam.status !== "tidak_dilakukan") return { enabled: false, reason: "Belum diperiksa" };
  return { enabled: true, reason: null };
}
