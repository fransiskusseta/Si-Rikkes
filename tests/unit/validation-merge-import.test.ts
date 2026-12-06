import { describe, expect, it } from "vitest";
import { applyStationPatch, mergeStations, type StationSnapshot } from "../../src/lib/clinical/merge";
import {
  countsAsNormal,
  hearingCanBeMarkedNormal,
  isValidVisus,
  validateAnthropometry,
} from "../../src/lib/clinical/validation";
import { validateImport } from "../../src/lib/import/csv";
import { publishableKeyProblem } from "../../src/lib/supabase";
import { completedMonths } from "../../src/lib/clinical/bmiForAge";
import { buildStudents, cohortSummary, qrToken, EVENT1 } from "../../src/lib/synthetic/cohort";

function station(partial: Partial<StationSnapshot> & Pick<StationSnapshot, "code" | "status">): StationSnapshot {
  return {
    required: true,
    outcome: "belum_dinilai",
    normalExplicit: false,
    verified: false,
    recommendation: null,
    notDoneReason: null,
    ...partial,
  };
}

describe("unexamined is not normal", () => {
  it("counts normal only for an explicit completed result", () => {
    expect(countsAsNormal({ status: "belum_diperiksa", outcome: "normal", normalExplicit: true })).toBe(false);
    expect(countsAsNormal({ status: "dalam_proses", outcome: "belum_dinilai", normalExplicit: false })).toBe(false);
    expect(countsAsNormal({ status: "tidak_dilakukan", outcome: "tidak_diperiksa", normalExplicit: false })).toBe(false);
    expect(countsAsNormal({ status: "selesai", outcome: "normal", normalExplicit: false })).toBe(false);
    expect(countsAsNormal({ status: "selesai", outcome: "normal", normalExplicit: true })).toBe(true);
  });

  it("merges stations without treating gaps as normal or as a finished file", () => {
    const merged = mergeStations([
      station({ code: "umum", status: "selesai", outcome: "normal", normalExplicit: true, verified: true }),
      station({ code: "gigi", status: "belum_diperiksa" }),
      station({ code: "tht", status: "tidak_dilakukan", outcome: "tidak_diperiksa", notDoneReason: "tidak kooperatif", verified: true }),
      station({ code: "mata", status: "dalam_proses" }),
    ]);
    expect(merged.complete).toBe(false);
    expect(merged.approvedForPrint).toBe(false);
    expect(merged.missing).toEqual(["gigi", "mata"]);
    expect(merged.normalCount).toBe(1);
    expect(merged.unexaminedMarkedNormal).toEqual([]);
  });

  it("keeps a saved station when another station is patched", () => {
    const next = applyStationPatch(
      [
        { code: "umum" as const, payload: { complaint: "batuk" } },
        { code: "gigi" as const, payload: { findings: ["karies"] } },
      ],
      "gigi",
      { findings: ["karies", "plak"] },
    );
    expect(next[0].payload).toEqual({ complaint: "batuk" });
    expect(next[1].payload).toEqual({ findings: ["karies", "plak"] });
  });
});

describe("measurement and hearing validation", () => {
  it("rejects impossible measurements and flags extreme school-age values", () => {
    expect(validateAnthropometry(0, 140).ok).toBe(false);
    expect(validateAnthropometry(250, 140).ok).toBe(false);
    expect(validateAnthropometry(30, 10).ok).toBe(false);
    expect(validateAnthropometry(30, 140)).toMatchObject({ ok: true, bmi: 15.31, warnings: [] });
    const extreme = validateAnthropometry(11.5, 155);
    expect(extreme.ok).toBe(true);
    expect(extreme.warnings.length).toBeGreaterThan(0);
    expect(extreme.bmi).toBe(4.79);
    expect(JSON.stringify(extreme)).not.toMatch(/gizi|stunting|obesitas/i);
  });

  it("accepts screening visus tokens and refuses a prose result", () => {
    expect(isValidVisus("6/6")).toBe(true);
    expect(isValidVisus("6/60")).toBe(true);
    expect(isValidVisus("CF")).toBe(true);
    expect(isValidVisus("normal")).toBe(false);
    expect(isValidVisus("20/20")).toBe(false);
    expect(isValidVisus("6/0")).toBe(false);
  });

  it("does not allow a normal hearing label when the test was not done", () => {
    expect(hearingCanBeMarkedNormal({ performed: false, method: null, right: null, left: null })).toBe(false);
    expect(hearingCanBeMarkedNormal({ performed: true, method: "tes bisik", right: null, left: "baik" })).toBe(false);
    expect(hearingCanBeMarkedNormal({ performed: true, method: "tes bisik", right: "baik", left: "baik" })).toBe(true);
  });
});

describe("import preview", () => {
  const ctx = {
    existingNos: new Set(["K1-01"]),
    classes: new Set(["1", "2"]),
    groups: new Set(["A", "B"]),
    today: "2026-12-06",
  };

  it("blocks duplicate numbers, unknown classes, and bad dates before commit", () => {
    const csv = [
      "nama,kelas,nomor_peserta,kelompok,jenis_kelamin,tanggal_lahir",
      "Ani Sintetik,1,K1-01,A,P,2018-01-02",
      "Budi Sintetik,9,K9-01,A,L,2018-01-02",
      "Cici Sintetik,1,K1-09,A,X,2018-01-02",
      "Dodi Sintetik,1,K1-10,A,L,2030-01-01",
      "Eka Sintetik,1,K1-10,A,L,2018-04-04",
      "Fajar Sintetik,2,K2-02,B,L,",
      "Gita Sintetik,1,K1-11,A,P,2018-06-06",
    ].join("\n");
    const preview = validateImport(csv, ctx);
    expect(preview.valid.map((row) => row.participantNo)).toEqual(["K1-11"]);
    expect(preview.errors.map((issue) => issue.message).join(" ")).toMatch(/sudah ada/);
    expect(preview.errors.map((issue) => issue.message).join(" ")).toMatch(/Kelas/);
    expect(preview.errors.map((issue) => issue.message).join(" ")).toMatch(/Jenis kelamin/);
    expect(preview.errors.map((issue) => issue.message).join(" ")).toMatch(/Tanggal lahir/);
    expect(preview.errors.map((issue) => issue.message).join(" ")).toMatch(/dobel/);
  });
});

describe("frontend key guard", () => {
  it("rejects a service role JWT and accepts a non-JWT publishable key", () => {
    const header = Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url");
    const body = Buffer.from(JSON.stringify({ role: "service_role" })).toString("base64url");
    expect(publishableKeyProblem(`${header}.${body}.sig`)).toMatch(/service_role/);
    expect(publishableKeyProblem("sb_publishable_example")).toBeNull();
  });
});

describe("synthetic cohort", () => {
  const students = buildStudents();

  it("builds 150 students in 6 classes and 4 rotation groups", () => {
    const summary = cohortSummary(students);
    expect(summary).toEqual({
      total: 150,
      byClass: { "1": 25, "2": 25, "3": 25, "4": 25, "5": 25, "6": 25 },
      byGroup: { A: 38, B: 37, C: 38, D: 37 },
      examinations: 600,
    });
  });

  it("gives every student a sex and a school-age date of birth", () => {
    for (const student of students) {
      expect(student.sex === "L" || student.sex === "P").toBe(true);
      const months = completedMonths(student.birthDate, EVENT1.eventDate);
      expect(months).not.toBeNull();
      expect(months!).toBeGreaterThanOrEqual(61);
      expect(months!).toBeLessThanOrEqual(228);
    }
  });

  it("keeps names out of QR tokens", () => {
    for (const student of students) {
      expect(student.qrToken).toMatch(/^[0-9a-f]{32}$/);
      expect(student.qrToken).toBe(qrToken(student.participantNo));
      expect(student.qrToken.includes(student.fullName.toLowerCase())).toBe(false);
      expect(student.qrToken.includes(student.participantNo.toLowerCase())).toBe(false);
    }
  });
});
