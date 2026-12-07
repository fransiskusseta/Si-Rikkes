import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  anthropometryView,
  assessNutrition,
  bmiAtZ,
  categoryForZ,
  completedMonths,
  formatBmi,
  KELAINAN_OPTION_LABEL,
  NORMAL_OPTION_LABEL,
  whoLms,
  whoMonthCount,
  zFromBmi,
} from "../../src/lib/clinical/bmiForAge";

const published = JSON.parse(readFileSync(new URL("../fixtures/who2007-bmi-published.json", import.meta.url), "utf8")) as {
  rows: {
    sex: "L" | "P";
    month: number;
    l: number;
    m: number;
    s: number;
    sd3neg: number;
    sd2neg: number;
    sd0: number;
    sd1: number;
    sd2: number;
  }[];
};

describe("WHO 2007 BMI-for-age", () => {
  it("embeds both sexes for months 61 through 228", () => {
    expect(whoMonthCount("L")).toBe(168);
    expect(whoMonthCount("P")).toBe(168);
    expect(whoLms("L", 60)).toBeNull();
    expect(whoLms("P", 229)).toBeNull();
  });

  it("matches published LMS rows and their SD cut-points", () => {
    for (const row of published.rows) {
      const lms = whoLms(row.sex, row.month);
      expect(lms).toEqual({ l: row.l, m: row.m, s: row.s });
      if (!lms) continue;
      expect(bmiAtZ(-3, lms.l, lms.m, lms.s)).toBeCloseTo(row.sd3neg, 2);
      expect(bmiAtZ(-2, lms.l, lms.m, lms.s)).toBeCloseTo(row.sd2neg, 2);
      expect(bmiAtZ(0, lms.l, lms.m, lms.s)).toBeCloseTo(row.sd0, 2);
      expect(bmiAtZ(1, lms.l, lms.m, lms.s)).toBeCloseTo(row.sd1, 2);
      expect(bmiAtZ(2, lms.l, lms.m, lms.s)).toBeCloseTo(row.sd2, 2);
    }
  });

  it("classifies both sexes on the Permenkes boundaries", () => {
    for (const sex of ["L", "P"] as const) {
      const lms = whoLms(sex, 120);
      expect(lms).not.toBeNull();
      if (!lms) continue;
      const at = (z: number) => bmiAtZ(z, lms.l, lms.m, lms.s);
      expect(categoryForZ(zFromBmi(at(-3) - 0.05, lms.l, lms.m, lms.s))).toBe("gizi_buruk");
      expect(categoryForZ(zFromBmi(at(-3), lms.l, lms.m, lms.s))).toBe("gizi_kurang");
      expect(categoryForZ(zFromBmi(at(-2), lms.l, lms.m, lms.s))).toBe("gizi_baik");
      expect(categoryForZ(zFromBmi(at(1), lms.l, lms.m, lms.s))).toBe("gizi_baik");
      expect(categoryForZ(zFromBmi(at(1) + 0.05, lms.l, lms.m, lms.s))).toBe("gizi_lebih");
      expect(categoryForZ(zFromBmi(at(2), lms.l, lms.m, lms.s))).toBe("gizi_lebih");
      expect(categoryForZ(zFromBmi(at(2) + 0.05, lms.l, lms.m, lms.s))).toBe("obesitas");
      const exact = assessNutrition({ bmi: at(0), sex, birthDate: "2016-12-14", examDate: "2026-12-14" });
      expect(completedMonths("2016-12-14", "2026-12-14")).toBe(120);
      expect(exact.code).toBe("gizi_baik");
      expect(exact.label).toBe("Gizi baik (normal)");
    }
  });

  it("does not guess when sex, birth date, or age is unusable", () => {
    expect(assessNutrition({ bmi: 16, sex: "tidak_dicatat", birthDate: "2016-01-01", examDate: "2026-12-14" }).reason).toMatch(/Jenis kelamin/);
    expect(assessNutrition({ bmi: 16, sex: "L", birthDate: null, examDate: "2026-12-14" }).reason).toMatch(/Tanggal lahir/);
    expect(assessNutrition({ bmi: null, sex: "P", birthDate: "2016-01-01", examDate: "2026-12-14" }).reason).toMatch(/Berat atau tinggi/);
    expect(assessNutrition({ bmi: 16, sex: "L", birthDate: "2022-01-14", examDate: "2026-12-14" }).reason).toMatch(/61/);
    expect(assessNutrition({ bmi: 22, sex: "P", birthDate: "2000-01-01", examDate: "2026-12-14" }).reason).toMatch(/228/);
    const blank = anthropometryView({
      weightText: "",
      heightText: "140",
      sex: "L",
      birthDate: "2016-01-01",
      eventDate: "2026-12-14",
      saved: null,
    });
    expect(blank.bmiText).toBe("–");
    expect(blank.zText).toBe("–");
    expect(blank.statusText).toMatch(/tidak dapat ditentukan/);
    const live = anthropometryView({
      weightText: "30",
      heightText: "140",
      sex: "L",
      birthDate: "2016-12-14",
      eventDate: "2026-12-14",
      saved: null,
    });
    expect(live.bmiText).toBe(formatBmi(15.31));
    expect(live.zText).not.toBe("–");
    expect(NORMAL_OPTION_LABEL).toBe("Normal");
    expect(KELAINAN_OPTION_LABEL).toBe("Ada kelainan");
    expect(`${NORMAL_OPTION_LABEL} ${KELAINAN_OPTION_LABEL}`).not.toMatch(/eksplisit|kosong berarti/i);
  });
});
