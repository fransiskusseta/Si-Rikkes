import { describe, expect, it } from "vitest";
import { buildSections, type ReportExam } from "../../src/lib/report/buildReport";
import { anjuranLabel, clinicalFindingLabel, examStatusLabel } from "../../src/lib/report/labels";
import {
  deriveTht,
  hearingPayload,
  suggestAnjuran,
  thtSummary,
  type ThtState,
} from "../../src/lib/clinical/tapExam";

function ready(over: Partial<ThtState> = {}): ThtState {
  return {
    ear: { kanan: "normal", kiri: "normal" },
    earFindings: [],
    hearing: "tidak",
    method: "",
    methodNote: "",
    hear: { kanan: "unset", kiri: "unset" },
    nose: "normal",
    noseFindings: [],
    tonsil: { kanan: 1, kiri: 2 },
    throatFindings: [],
    ...over,
  };
}

describe("tap exam status", () => {
  it("treats a fully normal THT exam as normal, without calling skipped hearing normal", () => {
    const state = ready();
    expect(deriveTht(state)).toEqual({ outcome: "normal", empty: [] });
    expect(thtSummary(state)).toBe("Semua bagian normal; Pendengaran: tidak dilakukan");
    expect(hearingPayload(state)?.hearing_impression).toBe("tidak_dilakukan");
    expect(hearingPayload(state)?.hearing_impression).not.toBe("normal");
  });

  it("counts T3 or T4 on either tonsil as kelainan and treats an untouched side as normal", () => {
    expect(deriveTht(ready({ tonsil: { kanan: 1, kiri: 3 } })).outcome).toBe("kelainan");
    expect(deriveTht(ready({ tonsil: { kanan: 4, kiri: 0 } })).outcome).toBe("kelainan");
    expect(deriveTht(ready({ tonsil: { kanan: 2, kiri: null } }))).toEqual({ outcome: "normal", empty: [] });
    expect(deriveTht(ready({ tonsil: { kanan: null, kiri: null } }))).toEqual({ outcome: "normal", empty: [] });
    expect(deriveTht(ready({ throatFindings: ["faringitis", "lainnya"] }))).toEqual({ outcome: "normal", empty: [] });
    expect(thtSummary(ready({
      ear: { kanan: "normal", kiri: "abnormal" },
      earFindings: [{ code: "serumen_sumbatan", side: "kiri" }],
      tonsil: { kanan: 2, kiri: 3 },
    }))).toContain("Telinga kiri: Serumen obturan");
    expect(thtSummary(ready({ tonsil: { kanan: 2, kiri: 3 } }))).toContain("Tonsil kiri: T3");
  });

  it("does not finish while a required section is untouched and suggests serumen referral", () => {
    const state = ready({ ear: { kanan: "unset", kiri: "normal" } });
    expect(deriveTht(state).outcome).toBeNull();
    expect(deriveTht(state).empty).toContain("Telinga kanan");
    const obstructed = ready({
      ear: { kanan: "abnormal", kiri: "normal" },
      earFindings: [{ code: "serumen_sumbatan", side: "kanan" }],
    });
    expect(deriveTht(obstructed).outcome).toBe("kelainan");
    expect(suggestAnjuran(obstructed)).toContain("Rujuk untuk pembersihan serumen");
    const heard = ready({
      hearing: "ya",
      method: "tes bisik",
      hear: { kanan: "normal", kiri: "curiga_gangguan" },
    });
    expect(hearingPayload(heard)?.hearing_impression).toBe("kelainan");
    expect(deriveTht(heard).outcome).toBe("kelainan");
  });

  it("prints both tonsil sides with readable grades", () => {
    const exam: ReportExam = {
      code: "tht",
      required: true,
      status: "selesai",
      outcome: "kelainan",
      normalExplicit: false,
      verified: true,
      verifierName: null,
      recommendation: null,
      notDoneReason: null,
      ent: {
        hearingPerformed: false,
        hearingMethod: null,
        hearingRight: null,
        hearingLeft: null,
        hearingImpression: "tidak_dilakukan",
        notes: null,
        findings: [
          { code: "tonsil_t2", side: "kanan", detail: null },
          { code: "tonsil_t4", side: "kiri", detail: null },
        ],
      },
    };
    const text = buildSections([exam]).flatMap((section) => section.lines).join("\n");
    expect(text).toContain("Tonsil kanan: T2 (25–50% orofaring)");
    expect(text).toContain("Tonsil kiri: T4 (>75% orofaring)");
    expect(text).toContain("Pendengaran: Tidak dilakukan.");
    expect(text).not.toMatch(/tonsil_t2|kosong berarti normal/i);
  });

  it("shows Indonesian status and prefers the stored anjuran sentence", () => {
    expect(examStatusLabel("belum_diperiksa", "belum_dinilai")).toBe("Belum diperiksa");
    expect(examStatusLabel("selesai", "kelainan")).toBe("Selesai · Ada kelainan");
    expect(anjuranLabel("rujukan", "Rujuk untuk pembersihan serumen obturan")).toBe("Rujuk untuk pembersihan serumen obturan");
    expect(anjuranLabel("tidak_perlu_tindak_lanjut", null)).toBe("Tidak perlu tindak lanjut khusus");
    expect(anjuranLabel("rujukan", null)).not.toBe("rujukan");
    expect(clinicalFindingLabel("serumen_sumbatan")).toBe("Serumen obturan");
    expect(clinicalFindingLabel("hipertrofi_tonsil")).toBe("Hipertrofi tonsil");
    expect(clinicalFindingLabel("tonsil_t1")).toBe("Tonsil T1");
    expect(clinicalFindingLabel("tonsil_t3")).toBe("Tonsil T3");
    expect(clinicalFindingLabel("karies")).toBe("Karies");
  });
});
