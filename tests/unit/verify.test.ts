import { describe, expect, it } from "vitest";
import { errorText } from "../../src/lib/api";
import { verifyAction } from "../../src/lib/verify";

describe("verifier actions", () => {
  it("maps verify and print failures to Indonesian", () => {
    expect(errorText({ message: "cannot_verify_incomplete", code: "23514" })).toBe("Pos ini belum diperiksa, belum bisa disahkan.");
    expect(errorText({ message: "not_approved", code: "42501" })).toBe("Laporan belum disahkan, jadi belum dicatat sebagai tercetak.");
    expect(errorText({ message: "event_closed" })).toBe("Kegiatan sudah ditutup.");
    expect(errorText({ message: "mystery_code" })).toBe("Permintaan ditolak server.");
    expect(errorText({ message: "mystery_code" })).not.toContain("mystery_code");
  });

  it("does not offer signing an empty or already signed post", () => {
    expect(verifyAction({ status: "belum_diperiksa", verified_at: null })).toEqual({ enabled: false, reason: "Belum diperiksa" });
    expect(verifyAction({ status: "selesai", verified_at: "2026-12-14T00:00:00Z" })).toEqual({ enabled: false, reason: "Sudah disahkan" });
    expect(verifyAction({ status: "selesai", verified_at: null }).enabled).toBe(true);
    expect(verifyAction({ status: "tidak_dilakukan", verified_at: null }).enabled).toBe(true);
  });
});
