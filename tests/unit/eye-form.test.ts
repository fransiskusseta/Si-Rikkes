import { describe, expect, it } from "vitest";
import { autoPenurunan, eyeFindingLabel, eyeSummary, visusReduced } from "../../src/lib/clinical/eye";
import { isValidVisus } from "../../src/lib/clinical/validation";

describe("mata visus", () => {
  it("marks every value worse than 6/6 as penurunan and leaves 6/6 clear", () => {
    expect(visusReduced("6/6")).toBe(false);
    expect(visusReduced("6/5")).toBe(false);
    expect(visusReduced("")).toBe(false);
    for (const value of ["6/9", "6/12", "6/18", "6/24", "6/36", "6/60", "5/60", "4/60", "3/60", "2/60", "1/60", "CF", "HM", "LP"]) {
      expect(visusReduced(value), value).toBe(true);
    }
    expect(autoPenurunan("6/9", "6/6")).toEqual([{ code: "penurunan_visus", side: "OD" }]);
    expect(autoPenurunan("6/6", "1/60")).toEqual([{ code: "penurunan_visus", side: "OS" }]);
    expect(autoPenurunan("CF", "HM")).toEqual([
      { code: "penurunan_visus", side: "OD" },
      { code: "penurunan_visus", side: "OS" },
    ]);
    expect(autoPenurunan("6/6", "6/6")).toEqual([]);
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

  it("accepts the stored low-vision tokens", () => {
    expect(isValidVisus("4/60")).toBe(true);
    expect(isValidVisus("CF")).toBe(true);
    expect(isValidVisus("HM")).toBe(true);
    expect(isValidVisus("LP")).toBe(true);
    expect(isValidVisus("Hitung jari")).toBe(false);
  });
});