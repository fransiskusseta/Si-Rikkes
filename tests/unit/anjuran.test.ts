import { describe, expect, it } from "vitest";
import { ANJURAN_DEFAULTS, anjuranFor, stillRequired } from "../../src/lib/clinical/anjuran";

describe("anjuran templates", () => {
  it("uses the seeded sentence, including the mata referral", () => {
    expect(anjuranFor("mata", "kelainan", null)).toBe("Konsultasi ke poli mata RSAL dr. Midiyato Suratani");
    expect(anjuranFor("mata", "normal", null)).toBe("Tidak perlu tindak lanjut");
    expect(anjuranFor("gigi", "kelainan", [{ station_code: "gigi", outcome: "kelainan", body: "  Teks baru  " }])).toBe("Teks baru");
    expect(anjuranFor("umum", "kelainan", [])).toBe(ANJURAN_DEFAULTS.umum.kelainan);
  });

  it("marks only unanswered required prompts", () => {
    expect(stillRequired(false)).toBe(true);
    expect(stillRequired(true)).toBe(false);
  });
});