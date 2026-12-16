import { describe, expect, it } from "vitest";
import { buildReports, buildSections } from "../../src/lib/report/buildReport";
import { renderReportsHtml } from "../../src/lib/report/renderReportHtml";
import { buildStudents, EVENT1, toReportStudent } from "../../src/lib/synthetic/cohort";

const event = {
  name: EVENT1.name,
  eventDate: EVENT1.eventDate,
  location: EVENT1.location,
  institutionName: EVENT1.institutionName,
  schoolName: EVENT1.schoolName,
};

describe("report wording", () => {
  const reports = buildReports(buildStudents().map(toReportStudent));

  it("never labels an unexamined or unfinished station as normal", () => {
    const untouched = reports.find((report) => report.student.participantNo === "K1-01")!;
    for (const section of untouched.sheets[0].sections) {
      expect(section.stateLabel).toBe("Belum diperiksa");
      expect(`${section.stateLabel} ${section.lines.join(" ")}`).not.toMatch(/normal/i);
    }
    const partial = reports.find((report) => report.student.participantNo === "K6-25")!;
    const gigi = partial.sheets.flatMap((sheet) => sheet.sections).find((section) => section.code === "gigi")!;
    expect(gigi.stateLabel).toBe("Pemeriksaan belum selesai");
    expect(gigi.stateLabel).not.toMatch(/normal/i);
    const waiting = reports.find((report) => report.student.participantNo === "K1-05")!;
    const umum = waiting.sheets.flatMap((sheet) => sheet.sections).find((section) => section.code === "umum")!;
    expect(umum.stateLabel).toBe("Menunggu pengesahan");
    expect(`${umum.stateLabel} ${umum.lines.join(" ")}`).not.toMatch(/normal/i);
  });

  it("keeps hearing that was not performed distinct from a normal result", () => {
    const student = reports.find((report) => report.student.participantNo === "K4-01")!;
    const tht = student.sheets.flatMap((sheet) => sheet.sections).find((section) => section.code === "tht")!;
    expect(tht.lines.join("\n")).toContain("Pendengaran: Tidak dilakukan.");
    expect(tht.lines.join("\n")).not.toMatch(/Pendengaran:.*Normal/);
  });

  it("shows the mixed-dentition index only when the chart is complete", () => {
    const many = reports.find((report) => report.student.participantNo === "K2-01")!;
    const text = many.sheets.flatMap((sheet) => sheet.sections.flatMap((section) => section.lines)).join("\n");
    expect(many.sheets).toHaveLength(1);
    expect(many.sheets[0].sections.map((section) => section.code)).toEqual(["umum", "gigi", "tht", "mata"]);
    const gigiLines = many.sheets[0].sections.find((section) => section.code === "gigi")?.lines.join("\n") ?? "";
    expect(gigiLines).toContain("dmft (gigi susu): d=2 m=1 f=0 jumlah=3");
    const chart = many.sheets[0].sections.find((section) => section.code === "gigi")?.chartHtml ?? "";
    expect(chart).toContain("Gigi tetap");
    expect(chart).toContain("Gigi susu");
    for (const fdi of [54, 74, 75, 85]) expect(chart).toContain(String(fdi));
    const mataLines = many.sheets[0].sections.find((section) => section.code === "mata")?.lines ?? [];
    expect(mataLines.filter((line) => /kacamata/i.test(line))).toHaveLength(1);
    expect(text).toContain("dmft (gigi susu): d=2 m=1 f=0 jumlah=3");
    expect(text).toContain("DMFT (gigi tetap): D=2 M=0 F=1 jumlah=3");
    expect(text).toContain("Sisa akar");
    expect(text).toContain("Karang gigi");
    expect(text).not.toContain("Kebersihan mulut");
    expect(text).not.toMatch(/S5|Maloklusi|S1 rahang/);
    const partial = buildSections(
      toReportStudent(buildStudents().find((student) => student.participantNo === "K1-04")!).exams,
    );
    expect(partial.find((section) => section.code === "gigi")?.lines.join(" ")).not.toContain("jumlah=");
  });

  it("does not treat free-text umum notes as a finding unless Normal or Ada kelainan was chosen", () => {
    const notes = buildSections([{
      code: "umum",
      required: true,
      status: "selesai",
      outcome: "kelainan",
      normalExplicit: false,
      verified: true,
      verifierName: null,
      recommendation: "kontrol_rutin",
      notDoneReason: null,
      general: {
        weightKg: 26,
        heightCm: 123,
        bmi: null,
        complaint: "Sering mengantuk di kelas",
        physical: "Skrining singkat, tanpa temuan gawat",
        other: null,
      },
    }]);
    expect(notes.find((section) => section.code === "umum")?.stateLabel).toBe("Normal");
    expect(notes.find((section) => section.code === "umum")?.lines.join(" ")).toContain("Sering mengantuk di kelas");
    const chosen = buildSections([{
      code: "umum",
      required: true,
      status: "selesai",
      outcome: "kelainan",
      normalExplicit: false,
      verified: true,
      verifierName: null,
      recommendation: "kontrol_rutin",
      notDoneReason: null,
      general: {
        weightKg: 26,
        heightCm: 123,
        bmi: null,
        complaint: "Sering mengantuk di kelas",
        physical: "Tidak ada kelainan",
        other: null,
        sectionChoices: { keluhan: "abnormal", fisik: "normal" },
      },
    }]);
    expect(chosen.find((section) => section.code === "umum")?.stateLabel).toBe("Ada temuan");
  });

  it("sorts one identity per sheet and separates students", () => {
    const sheets = reports.flatMap((report) => report.sheets);
    const seen: string[] = [];
    for (const sheet of sheets) {
      expect(sheet.participantNo).toMatch(/^K[1-6]-\d{2}$/);
      if (seen[seen.length - 1] !== sheet.participantNo) seen.push(sheet.participantNo);
    }
    expect(seen).toHaveLength(150);
    expect(seen[0]).toBe("K1-01");
    expect(seen[24]).toBe("K1-25");
    expect(seen[25]).toBe("K2-01");
    expect(seen[149]).toBe("K6-25");
    const html = renderReportsHtml(event, reports);
    const blocks = html.split('class="sheet"').slice(1);
    expect(blocks.length).toBe(sheets.length);
    for (const block of blocks) {
      const ids = [...block.matchAll(/data-participant="([^"]+)"/g)].map((match) => match[1]);
      expect(new Set(ids).size).toBe(1);
    }
    expect(html).toContain("page-break-after: always");
    expect(html).toContain("Siswa Sintetik Banyak Temuan");
    expect(html).toContain("Rumkital Dr. Midiyato Suratani");
  });
});
