import { describe, expect, it } from "vitest";
import { correctionLabel, eyeAutoFindings, eyeConclusion, eyeFindingLabel, eyeSummary, initialStrabismus, visusReduced } from "../../src/lib/clinical/eye";
import { isValidVisus } from "../../src/lib/clinical/validation";

describe("mata visus", () => {
  it("marks every value worse than 6/6 as penurunan and leaves 6/6 clear", () => {
    expect(visusReduced("6/6")).toBe(false);
    expect(visusReduced("6/5")).toBe(false);
    expect(visusReduced("")).toBe(false);
    for (const value of ["6/9", "6/12", "6/18", "6/24", "6/36", "6/60", "5/60", "4/60", "3/60", "2/60", "1/60", "CF", "HM", "LP"]) {
      expect(visusReduced(value), value).toBe(true);
    }
    expect(eyeAutoFindings("6/9", "6/6", "tidak")).toEqual([
      { code: "penurunan_visus", side: "OD" },
      { code: "dugaan_refraksi", side: "OD" },
    ]);
    expect(eyeAutoFindings("6/6", "1/60", "tidak")).toEqual([
      { code: "penurunan_visus", side: "OS" },
      { code: "dugaan_refraksi", side: "OS" },
    ]);
    expect(eyeAutoFindings("CF", "HM", "ada")).toEqual([
      { code: "penurunan_visus", side: "OD" },
      { code: "penurunan_visus", side: "OS" },
      { code: "dugaan_refraksi", side: "bilateral" },
      { code: "strabismus", side: "bilateral" },
    ]);
    expect(eyeAutoFindings("6/6", "6/6", "tidak")).toEqual([]);
    expect(eyeAutoFindings("6/6", "6/6", "ada")).toEqual([{ code: "strabismus", side: "bilateral" }]);
  });

  it("writes a plain conclusion and restores strabismus from a saved exam", () => {
    expect(eyeConclusion("6/6", "6/6", "tidak")).toBe("Normal");
    expect(eyeConclusion("6/6", "6/6", "unset")).toBe("");
    expect(eyeConclusion("6/12", "6/18", "tidak")).toBe("Penurunan visus kanan; Penurunan visus kiri; Dugaan kelainan refraksi, kedua mata");
    expect(eyeConclusion("6/9", "6/6", "ada")).toBe("Penurunan visus kanan; Dugaan kelainan refraksi, mata kanan; Strabismus, kedua mata");
    expect(initialStrabismus("selesai", [])).toBe("tidak");
    expect(initialStrabismus("selesai", [{ code: "strabismus" }])).toBe("ada");
    expect(initialStrabismus("belum_diperiksa", [])).toBe("unset");
    expect(initialStrabismus("dalam_proses", [{ code: "strabismus" }])).toBe("ada");
  });

  it("renders finding codes as Indonesian summary labels", () => {
    expect(eyeFindingLabel("dugaan_refraksi", "bilateral")).toBe("Dugaan kelainan refraksi, kedua mata");
    expect(eyeFindingLabel("penurunan_visus", "OD")).toBe("Penurunan visus kanan");
    expect(eyeFindingLabel("penurunan_visus", "OS")).toBe("Penurunan visus kiri");
    expect(eyeFindingLabel("strabismus", "bilateral")).toBe("Strabismus, kedua mata");
    expect(eyeSummary([
      { code: "penurunan_visus", side: "OD" },
      { code: "dugaan_refraksi", side: "bilateral" },
    ])).toBe("Penurunan visus kanan; Dugaan kelainan refraksi, kedua mata");
    expect(eyeSummary([{ code: "dugaan_refraksi", side: "bilateral" }])).not.toContain("dugaan_refraksi");
  });

  it("labels koreksi chips and keeps the old dengan_koreksi value readable", () => {
    expect(correctionLabel("tanpa_koreksi")).toBe("Tanpa koreksi");
    expect(correctionLabel("kacamata")).toBe("Kacamata");
    expect(correctionLabel("lensa_kontak")).toBe("Lensa kontak");
    expect(correctionLabel("kacamata_tidak_dibawa")).toBe("Punya kacamata, tidak dibawa");
    expect(correctionLabel("dengan_koreksi")).toBe("Dengan koreksi");
    expect(correctionLabel("dengan_koreksi")).not.toBe("dengan_koreksi");
  });

  it("accepts the stored low-vision tokens", () => {
    expect(isValidVisus("4/60")).toBe(true);
    expect(isValidVisus("CF")).toBe(true);
    expect(isValidVisus("HM")).toBe(true);
    expect(isValidVisus("LP")).toBe(true);
    expect(isValidVisus("Hitung jari")).toBe(false);
  });
});