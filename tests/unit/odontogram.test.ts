import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Odontogram, checklistMatch, selectionAfterDentitionChange, toothFindingCount } from "../../src/components/Odontogram";
import { archTileRows, chartRows, crownDirection, isValidFdi, patientSide, rootCount, toothLayLabel, toothOnChart, toothShape, wisdomShownInitially, wisdomToggleLabel } from "../../src/lib/clinical/fdi";
import { PRESENCE_LABEL } from "../../src/lib/clinical/odontogram";
import { restoredSection, textChoice } from "../../src/lib/clinical/sectionChoice";
import {
  addFinding,
  addFindingOnTeeth,
  applyExplicitNormal,
  ChartError,
  affectsDentalOutcome,
  computeDentalIndex,
  gigiSaveOutcome,
  emptyChart,
  formatExamIndex,
  type Presence,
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
    expect(restoredSection(undefined, textChoice("Sakit kepala", "Tidak ada keluhan"))).toBe("unset");
    expect(restoredSection(undefined, textChoice("Tidak ada kelainan", "Tidak ada kelainan"))).toBe("normal");
    expect(restoredSection(undefined, textChoice("", "Tidak ada keluhan"))).toBe("unset");
    expect(restoredSection("normal", textChoice("masih ada teks", "Tidak ada keluhan"))).toBe("normal");
  });
});

describe("tooth tiles", () => {
  const finding = {
    id: "f1",
    code: "karies" as const,
    location: "gigi" as const,
    fdi: 16,
    sextant: null,
    site: null,
    fillingHasCaries: null,
    hygiene: null,
    malocclusion: null,
    lesion: null,
    detail: null,
  };

  it("renders seven teeth per permanent row and a finding caption, hiding third molars", () => {
    const html = renderToStaticMarkup(createElement(Odontogram, {
      teeth: [],
      findings: [finding, { ...finding, id: "f2", code: "tambalan", fillingHasCaries: false }],
      disabled: false,
      explicitNormal: false,
      protocolComplete: false,
      onAdd: () => {},
      onDelete: () => {},
      onPresence: () => {},
      onProtocol: () => {},
      onExplicit: () => {},
    }));
    expect(archTileRows("permanen")[0].rows[0]).toEqual([17, 16, 15, 14, 13, 12, 11]);
    expect(archTileRows("permanen", true)[0].rows[0][0]).toBe(18);
    expect(archTileRows("sulung")[0].rows).toEqual([[55, 54, 53, 52, 51], [61, 62, 63, 64, 65]]);
    expect(html).not.toContain("Selesai periksa gigi");
    expect(html).not.toContain("Kebersihan mulut");
    expect(html).toContain("Rahang atas");
    expect(html).toContain("Rahang bawah");
    expect(html).toContain(">17<");
    expect(html).toContain(">16<");
    expect(html).not.toContain(">18<");
    expect(html).toContain("2 temuan");
    expect(html).not.toContain("0 temuan");
    expect(html).toContain("Tampilkan gigi bungsu (8)");
    expect(html).not.toContain("Sextant");
    expect(html).not.toContain("S1 rahang");
    expect(html).toContain('role="switch"');
    expect(html).toContain('data-shape="incisor"');
    expect(html).toContain('data-shape="canine"');
    expect(html).toContain('data-shape="premolar"');
    expect(html).toContain('data-shape="molar"');
    expect(html).toContain('data-crown="down" data-roots="3" aria-hidden="true"><g transform="translate(0 100) scale(1 -1)">');
    expect(html).toContain('data-crown="up" data-roots="2" aria-hidden="true"><g>');
    expect(html).toContain('data-roots="3"');
    expect(html).toContain('data-roots="2"');
    expect(html).toContain('class="crown"');
    expect(html).not.toContain('fill="none"');
    expect(toothFindingCount([finding], 16)).toBe(1);
    expect(toothShape(11)).toBe("incisor");
    expect(toothShape(13)).toBe("canine");
    expect(toothShape(14)).toBe("premolar");
    expect(toothShape(16)).toBe("molar");
    expect(toothShape(51)).toBe("incisor");
    expect(toothShape(53)).toBe("canine");
    expect(toothShape(54)).toBe("molar");
    expect(toothShape(55)).toBe("molar");
    expect(crownDirection(16)).toBe("down");
    expect(crownDirection(55)).toBe("down");
    expect(crownDirection(36)).toBe("up");
    expect(crownDirection(75)).toBe("up");
    expect(rootCount(16)).toBe(3);
    expect(rootCount(26)).toBe(3);
    expect(rootCount(54)).toBe(3);
    expect(rootCount(36)).toBe(2);
    expect(rootCount(46)).toBe(2);
    expect(rootCount(74)).toBe(2);
    expect(rootCount(11)).toBe(1);
    expect(wisdomToggleLabel(false)).toBe("Tampilkan gigi bungsu (8)");
    expect(wisdomToggleLabel(true)).toBe("Sembunyikan gigi bungsu");
  });

  it("keeps the wisdom switch when third molars are shown and turns it on if an 8 already has a finding", () => {
    expect(wisdomShownInitially([])).toBe(false);
    expect(wisdomShownInitially([{ fdi: 18 }])).toBe(true);
    const html = renderToStaticMarkup(createElement(Odontogram, {
      teeth: [],
      findings: [{ ...finding, fdi: 18 }],
      disabled: false,
      explicitNormal: false,
      protocolComplete: false,
      onAdd: () => {},
      onDelete: () => {},
      onPresence: () => {},
      onProtocol: () => {},
      onExplicit: () => {},
    }));
    expect(html).toContain(">18<");
    expect(html).toContain("Sembunyikan gigi bungsu");
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-checked="true"');
  });

  it("clears a permanent tooth when switching to baby teeth and toggles a checklist row", () => {
    expect(selectionAfterDentitionChange(16, "sulung")).toBeNull();
    expect(selectionAfterDentitionChange(55, "sulung")).toBe(55);
    const tambalan = { ...finding, id: "t", code: "tambalan" as const, fillingHasCaries: false };
    expect(checklistMatch([finding, tambalan], 16, "karies")?.id).toBe("f1");
    expect(checklistMatch([tambalan], 16, "tambalan", true)).toBeUndefined();
    expect(checklistMatch([tambalan], 16, "tambalan", false)?.id).toBe("t");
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

  it("completes a dental exam without a sextant and ignores stored sextant rows", () => {
    const sextant = { code: "kalkulus" as const, location: "sextant" as const, hygiene: null };
    expect(affectsDentalOutcome(sextant)).toBe(false);
    expect(affectsDentalOutcome({ code: "kebersihan_mulut", location: "menyeluruh", hygiene: "buruk" })).toBe(false);
    expect(affectsDentalOutcome({ code: "karies", location: "gigi", hygiene: null })).toBe(true);
    const result = computeDentalIndex({
      examStatus: "selesai",
      protocolComplete: true,
      teeth: [{ fdi: 16, presence: "ada" }],
      findings: [{ code: "karies", fdi: 16 }],
    });
    expect(result.status).toBe("lengkap");
    const html = renderToStaticMarkup(createElement(Odontogram, {
      teeth: [{ fdi: 16, presence: "ada" }],
      findings: [{
        id: "sx",
        code: "kalkulus",
        location: "sextant",
        fdi: null,
        sextant: "S5",
        site: null,
        fillingHasCaries: null,
        hygiene: null,
        malocclusion: null,
        lesion: null,
        detail: null,
      }],
      disabled: false,
      explicitNormal: false,
      protocolComplete: true,
      onAdd: () => {},
      onDelete: () => {},
      onPresence: () => {},
      onProtocol: () => {},
      onExplicit: () => {},
    }));
    expect(html).not.toContain("Sextant");
    expect(html).not.toContain("Karang gigi");
    expect(html).not.toContain("Indeks lengkap");
    expect(html).not.toContain("belum dihitung");
    expect(html).not.toContain("otomatis");
    expect(html).toContain("dmft 0 (d0 m0 f0)");
    expect(html).toContain("DMFT 0 (D0 M0 F0)");
    expect(html).toContain("Belum ada temuan.");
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
  const showcaseTeeth: { fdi: number; presence: Presence }[] = [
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
  ];
  const showcaseFindings = [
    { code: "karies" as const, fdi: 16 },
    { code: "plak" as const, fdi: 16 },
    { code: "kalkulus" as const, fdi: 16 },
    { code: "kalkulus" as const, fdi: 31 },
    { code: "gingivitis" as const, fdi: 31 },
    { code: "karies" as const, fdi: 85 },
    { code: "abses" as const, fdi: 85 },
    { code: "karies" as const, fdi: 75 },
    { code: "sisa_akar" as const, fdi: 75 },
    { code: "tambalan" as const, fdi: 36, fillingHasCaries: false },
    { code: "tambalan" as const, fdi: 46, fillingHasCaries: true },
    { code: "karies_berulang" as const, fdi: 46 },
    { code: "kalkulus" as const, fdi: null },
  ];
  const showcase = computeDentalIndex({
    examStatus: "selesai",
    protocolComplete: true,
    teeth: showcaseTeeth,
    findings: showcaseFindings,
  });

  it("derives Simpan as normal only when nothing abnormal is recorded", () => {
    expect(gigiSaveOutcome([], [])).toBe("normal");
    expect(gigiSaveOutcome([{ code: "kebersihan_mulut", hygiene: "baik" }], [])).toBe("normal");
    expect(gigiSaveOutcome([{ code: "kebersihan_mulut", hygiene: "buruk" }], [])).toBe("normal");
    expect(gigiSaveOutcome([{ code: "kebersihan_mulut", hygiene: "sedang" }], [])).toBe("normal");
    expect(gigiSaveOutcome([{ code: "karies", hygiene: null }], [{ presence: "ada" }])).toBe("kelainan");
    expect(gigiSaveOutcome([], [{ presence: "hilang_karies" }])).toBe("kelainan");
    expect(gigiSaveOutcome([], [{ presence: "hilang_fisiologis" }])).toBe("normal");
  });

  it("counts the mixed-dentition showcase once per tooth", () => {
    expect(showcase).toMatchObject({ status: "lengkap", d: 2, m: 1, f: 0, dmft: 3, D: 2, M: 0, F: 1, DMFT: 3 });
    const line = formatExamIndex(showcaseTeeth, showcaseFindings);
    expect(`${line.primary} · ${line.permanent}`).toBe("dmft 3 (d2 m1 f0) · DMFT 3 (D2 M0 F1)");
    expect(formatExamIndex([], []).primary).toBe("dmft —");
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

  it("counts a caries or filling finding even when the tooth status would otherwise skip it", () => {
    const hidden = computeDentalIndex({
      examStatus: "selesai",
      protocolComplete: true,
      teeth: [
        { fdi: 16, presence: "belum_erupsi" },
        { fdi: 54, presence: "hilang_fisiologis" },
        { fdi: 11, presence: "hilang_lain" },
      ],
      findings: [
        { code: "karies", fdi: 16 },
        { code: "sisa_akar", fdi: 54 },
        { code: "tambalan", fdi: 11, fillingHasCaries: false },
      ],
    });
    expect(hidden).toMatchObject({ status: "lengkap", d: 1, D: 1, F: 1, dmft: 1, DMFT: 2 });
    const orphan = computeDentalIndex({
      examStatus: "selesai",
      protocolComplete: true,
      teeth: [],
      findings: [{ code: "karies", fdi: 26 }],
    });
    expect(orphan).toMatchObject({ status: "lengkap", D: 1, DMFT: 1, d: 0, dmft: 0 });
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
