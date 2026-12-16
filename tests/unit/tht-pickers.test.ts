import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OropharynxPicker } from "../../src/components/TonsilGrade";
import { TympanicPicker } from "../../src/components/TympanicMembrane";
import { MEMBRANE_TILES, TONSIL_GRADES, thtFindings, type ThtState } from "../../src/lib/clinical/tapExam";

function state(partial: Partial<ThtState>): ThtState {
  return {
    ear: { kanan: "abnormal", kiri: "normal" },
    earFindings: [],
    hearing: "tidak",
    method: "",
    methodNote: "",
    hear: { kanan: "unset", kiri: "unset" },
    nose: "normal",
    noseFindings: [],
    tonsil: { kanan: 1, kiri: 3 },
    throatFindings: [],
    ...partial,
  };
}

describe("THT pickers", () => {
  it("maps each tonsil tile to the stored grade code", () => {
    expect(TONSIL_GRADES.map((item) => [item.grade, item.code])).toEqual([
      [0, "tonsil_t0"],
      [1, "tonsil_t1"],
      [2, "tonsil_t2"],
      [3, "tonsil_t3"],
      [4, "tonsil_t4"],
    ]);
    const html = renderToStaticMarkup(createElement(OropharynxPicker, { kanan: 1, kiri: 3, onChange: () => {} }));
    expect(html.indexOf("Kanan")).toBeLessThan(html.indexOf("Kiri"));
    expect(html).toContain('aria-label="Tonsil kanan"');
    expect(html).toContain('aria-label="Tonsil kiri"');
    expect(html).toContain("tonsil-hit kanan marked");
    expect(html).toContain("tonsil-hit kiri abnormal");
    expect(html).not.toContain("Faringitis");
    expect(html).not.toContain("T1: &lt;25% orofaring");
    expect(thtFindings(state({})).filter((row) => row.code.startsWith("tonsil_"))).toEqual([
      { code: "tonsil_t1", side: "kanan" },
      { code: "tonsil_t3", side: "kiri" },
    ]);
  });

  it("maps each membrane tile to a code the current database accepts", () => {
    expect(MEMBRANE_TILES.map((item) => item.code)).toEqual([
      null,
      "serumen",
      "serumen_sumbatan",
      "kelainan_membran",
      "membran_sekret",
      "visualisasi_tidak_memungkinkan",
    ]);
    const html = renderToStaticMarkup(createElement(TympanicPicker, {
      sideLabel: "Membran timpani kiri",
      selected: ["serumen_sumbatan"],
      normal: false,
      onNormal: () => {},
      onToggle: () => {},
    }));
    expect(html).toContain('aria-label="Serumen obturan"');
    expect(html).toContain('aria-pressed="true"');
    expect(thtFindings(state({
      ear: { kanan: "normal", kiri: "abnormal" },
      earFindings: [{ code: "serumen_sumbatan", side: "kiri" }],
      tonsil: { kanan: 0, kiri: 0 },
    }))).toEqual(expect.arrayContaining([
      { code: "serumen_sumbatan", side: "kiri" },
      { code: "tonsil_t0", side: "kanan" },
      { code: "tonsil_t0", side: "kiri" },
    ]));
  });
});
