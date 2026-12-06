import { describe, expect, it } from "vitest";
import { chartRows, isValidFdi, patientSide, toothLayLabel, toothOnChart } from "../../src/lib/clinical/fdi";
import { PRESENCE_LABEL } from "../../src/lib/clinical/odontogram";
import { restoredSection, textChoice } from "../../src/lib/clinical/sectionChoice";
import {
  addFinding,
  addFindingOnTeeth,
  applyExplicitNormal,
  ChartError,
  computeDentalIndex,
  emptyChart,
  removeFinding,
  setPresence,
  updateFinding,
  type ChartState,
} from "../../src/lib/clinical/odontogram";

function chart(partial: Partial<ChartState> = {}): ChartState {
  return { ...emptyChart(), examStatus: "selesai", protocolComplete: true, ...partial };
}

describe("FDI chart", () => {
  it("keeps the patient's right on the viewer's left", () => {
    const permanent = chartRows("permanen");
    const primary = chartRows("sulung");
    expect(permanent.upper[0][0]).toBe(18);
    expect(permanent.upper[1][0]).toBe(21);
    expect(permanent.lower[0][0]).toBe(48);
    expect(permanent.lower[1][0]).toBe(31);
    expect(primary.upper[0]).toEqual([55, 54, 53, 52, 51]);
    expect(primary.lower[0][0]).toBe(85);
    expect(patientSide(16)).toBe("kanan");
    expect(toothOnChart(16, "permanen")).toBe(true);
    expect(toothOnChart(16, "sulung")).toBe(false);
    expect(toothLayLabel(16)).toContain("gigi tetap");
    expect(PRESENCE_LABEL.hilang_karies).toBe("Hilang karena karies");
    expect(PRESENCE_LABEL.belum_erupsi).toBe("Belum erupsi");
    expect(Object.values(PRESENCE_LABEL).join(" ")).not.toMatch(/belum_erupsi|hilang_karies/);
    expect(patientSide(26)).toBe("kiri");
    expect(patientSide(46)).toBe("kanan");
    expect(patientSide(36)).toBe("kiri");
    expect(patientSide(55)).toBe("kanan");
    expect(patientSide(75)).toBe("kiri");
    expect(toothLayLabel(16)).toContain("kanan");
    expect(toothLayLabel(16)).toContain("tetap");
    expect(toothLayLabel(75)).toContain("susu");
    expect(isValidFdi(19)).toBe(false);
    expect(isValidFdi(56)).toBe(false);
    expect(isValidFdi(85)).toBe(true);
  });

  it("restores Umum section buttons from saved choices or filled text", () => {
    expect(restoredSection("abnormal", "unset")).toBe("abnormal");
    expect(restoredSection("normal", "unset")).toBe("normal");
    expect(restoredSection(undefined, textChoice("Sakit kepala", "Tidak ada keluhan"))).toBe("abnormal");
    expect(restoredSection(undefined, textChoice("Tidak ada kelainan", "Tidak ada kelainan"))).toBe("normal");
    expect(restoredSection(undefined, textChoice("", "Tidak ada keluhan"))).toBe("unset");
    expect(restoredSection("normal", textChoice("masih ada teks", "Tidak ada keluhan"))).toBe("normal");
  });
});

describe("odontogram findings", () => {
  it("stores several findings on one tooth and deletes only one", () => {
    let state = chart();
    state = addFinding(state, { code: "karies", location: "gigi", fdi: 16 });
    state = addFinding(state, { code: "plak", location: "gigi", fdi: 16 });
    state = addFinding(state, { code: "kalkulus", location: "gigi", fdi: 16 });
    expect(state.findings).toHaveLength(3);
    const plak = state.findings.find((finding) => finding.code === "plak");
    state = removeFinding(state, plak!.id);
    expect(state.findings.map((finding) => finding.code).sort()).toEqual(["kalkulus", "karies"]);
  });

  it("applies one finding to many teeth", () => {
    const state = addFindingOnTeeth(chart(), { code: "karies" }, [16, 26, 75]);
    expect(state.findings).toHaveLength(3);
    expect(state.teeth.map((tooth) => tooth.fdi).sort()).toEqual([16, 26, 75]);
  });

  it("rejects a duplicate finding and an unerupted tooth with caries", () => {
    let state = chart();
    state = addFinding(state, { code: "karies", location: "gigi", fdi: 16 });
    expect(() => addFinding(state, { code: "karies", location: "gigi", fdi: 16 })).toThrow(ChartError);
    state = setPresence(emptyChart(), 21, "belum_erupsi");
    expect(() => addFinding(state, { code: "karies", location: "gigi", fdi: 21 })).toThrow(/tooth_status_conflict|tidak dapat/);
    state = addFinding(emptyChart(), { code: "karies", location: "gigi", fdi: 36 });
    expect(() => setPresence(state, 36, "hilang_fisiologis")).toThrow(ChartError);
  });

  it("edits one finding without removing the others", () => {
    let state = addFinding(chart(), { code: "tambalan", location: "gigi", fdi: 36, fillingHasCaries: false });
    state = addFinding(state, { code: "plak", location: "gigi", fdi: 36 });
    const filling = state.findings.find((finding) => finding.code === "tambalan")!;
    state = updateFinding(state, filling.id, { code: "tambalan", location: "gigi", fdi: 36, fillingHasCaries: true });
    expect(state.findings).toHaveLength(2);
    expect(state.findings.find((finding) => finding.id === filling.id)?.fillingHasCaries).toBe(true);
  });

  it("does not overwrite findings when marking other teeth explicitly normal", () => {
    let state = addFinding(chart({ protocolComplete: false, examStatus: "dalam_proses" }), {
      code: "karies",
      location: "gigi",
      fdi: 16,
    });
    state = setPresence(state, 16, "ada");
    state = applyExplicitNormal(state, [16, 11, 12, 21]);
    expect(state.explicitNormal).toBe(true);
    expect(state.findings.some((finding) => finding.code === "karies" && finding.fdi === 16)).toBe(true);
    expect(state.teeth.find((tooth) => tooth.fdi === 16)?.presence).toBe("ada");
    expect(state.teeth.find((tooth) => tooth.fdi === 11)?.presence).toBe("ada");
  });
});

describe("dmft / DMFT", () => {
  const showcase = computeDentalIndex({
    examStatus: "selesai",
    protocolComplete: true,
    teeth: [
      { fdi: 16, presence: "ada" },
      { fdi: 31, presence: "ada" },
      { fdi: 85, presence: "ada" },
      { fdi: 75, presence: "ada" },
      { fdi: 36, presence: "ada" },
      { fdi: 46, presence: "ada" },
      { fdi: 54, presence: "hilang_fisiologis" },
      { fdi: 74, presence: "hilang_karies" },
      { fdi: 11, presence: "ada" },
      { fdi: 21, presence: "belum_erupsi" },
    ],
    findings: [
      { code: "karies", fdi: 16 },
      { code: "plak", fdi: 16 },
      { code: "kalkulus", fdi: 16 },
      { code: "kalkulus", fdi: 31 },
      { code: "gingivitis", fdi: 31 },
      { code: "karies", fdi: 85 },
      { code: "abses", fdi: 85 },
      { code: "karies", fdi: 75 },
      { code: "sisa_akar", fdi: 75 },
      { code: "tambalan", fdi: 36, fillingHasCaries: false },
      { code: "tambalan", fdi: 46, fillingHasCaries: true },
      { code: "karies_berulang", fdi: 46 },
      { code: "kalkulus", fdi: null },
    ],
  });

  it("counts the mixed-dentition showcase once per tooth", () => {
    expect(showcase).toMatchObject({ status: "lengkap", d: 2, m: 1, f: 0, dmft: 3, D: 2, M: 0, F: 1, DMFT: 3 });
  });

  it("does not count physiological loss, other loss, or a sound tooth", () => {
    const result = computeDentalIndex({
      examStatus: "selesai",
      protocolComplete: true,
      teeth: [
        { fdi: 54, presence: "hilang_fisiologis" },
        { fdi: 64, presence: "hilang_lain" },
        { fdi: 11, presence: "ada" },
      ],
      findings: [],
    });
    expect(result).toMatchObject({ status: "lengkap", d: 0, m: 0, f: 0, dmft: 0, D: 0, M: 0, F: 0, DMFT: 0 });
  });

  it("counts a filled tooth with active caries only as decayed", () => {
    const result = computeDentalIndex({
      examStatus: "selesai",
      protocolComplete: true,
      teeth: [{ fdi: 26, presence: "ada" }],
      findings: [
        { code: "tambalan", fdi: 26, fillingHasCaries: false },
        { code: "karies", fdi: 26 },
      ],
    });
    expect(result).toMatchObject({ D: 1, F: 0, DMFT: 1, d: 0 });
  });

  it("withholds a definitive index from a partial chart", () => {
    const partial = computeDentalIndex({
      examStatus: "dalam_proses",
      protocolComplete: false,
      teeth: [{ fdi: 16, presence: "ada" }],
      findings: [{ code: "karies", fdi: 16 }],
    });
    expect(partial.status).toBe("parsial");
    expect(partial.dmft).toBeNull();
    expect(partial.DMFT).toBeNull();
    const empty = computeDentalIndex({
      examStatus: "belum_diperiksa",
      protocolComplete: false,
      teeth: [],
      findings: [],
    });
    expect(empty.status).toBe("tidak_tersedia");
    expect(empty.d).toBeNull();
  });
});
