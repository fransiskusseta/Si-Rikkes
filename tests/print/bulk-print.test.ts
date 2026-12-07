import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { describe, expect, it } from "vitest";
import { STATUS_GIZI_HEADING } from "../../src/lib/clinical/bmiForAge";
import { buildReports } from "../../src/lib/report/buildReport";
import { renderReportsHtml } from "../../src/lib/report/renderReportHtml";
import { EVENT1, buildStudents, toReportStudent } from "../../src/lib/synthetic/cohort";

describe("bulk A4 print", () => {
  it("prints all 150 synthetic students in class order, one identity per page", async () => {
    const started = performance.now();
    const reports = buildReports(buildStudents().map(toReportStudent));
    const html = renderReportsHtml(
      {
        name: EVENT1.name,
        eventDate: EVENT1.eventDate,
        location: EVENT1.location,
        institutionName: EVENT1.institutionName,
        schoolName: EVENT1.schoolName,
      },
      reports,
    );
    const htmlMs = performance.now() - started;
    const dir = mkdtempSync(join(tmpdir(), "si-rikkes-print-"));
    const htmlPath = join(dir, "laporan.html");
    const pdfPath = join(dir, "laporan.pdf");
    writeFileSync(htmlPath, html);

    const browser = await chromium.launch();
    const page = await browser.newPage();
    await page.goto(`file://${htmlPath}`, { waitUntil: "load" });
    const pdfStarted = performance.now();
    await page.pdf({
      path: pdfPath,
      format: "A4",
      printBackground: true,
      margin: { top: "0", right: "0", bottom: "0", left: "0" },
    });
    await browser.close();
    const pdfMs = performance.now() - pdfStarted;

    const text = execFileSync("pdftotext", ["-layout", pdfPath, "-"], {
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    });
    const pages = text.split("\f").filter((pageText) => pageText.trim().length > 0);
    const order: string[] = [];
    for (const pageText of pages) {
      const ids = [...pageText.matchAll(/\bK[1-6]-\d{2}\b/g)].map((match) => match[0]);
      expect(new Set(ids).size, pageText.slice(0, 240)).toBe(1);
      const id = ids[0];
      if (order[order.length - 1] !== id) order.push(id);
    }
    expect(order).toHaveLength(150);
    expect(order[0]).toBe("K1-01");
    expect(order[25]).toBe("K2-01");
    expect(order[149]).toBe("K6-25");
    for (let i = 1; i < order.length; i += 1) {
      expect(order[i] > order[i - 1]).toBe(true);
    }

    const first = pages.find((pageText) => pageText.includes("K1-01"))!;
    expect(first).toContain("Siswa Sintetik K1-01");
    expect(first).toContain("Belum diperiksa");
    expect(first).not.toMatch(/\bNormal\b/);

    const k201Pages = pages.filter((pageText) => pageText.includes("K2-01"));
    expect(k201Pages).toHaveLength(1);
    const many = k201Pages[0];
    expect(many).toContain("Siswa Sintetik Banyak Temuan");
    expect(many).toContain("D/d karies");
    expect(many).not.toContain("Gigi dan mulut (lanjutan)");
    expect(many.match(/kacamata/gi)?.length).toBe(1);
    expect(many).toContain("dmft (gigi susu): d=2 m=1 f=0 jumlah=3");
    expect(many).toContain("Tonsil kanan: T2 (25–50% orofaring)");
    expect(many).toContain("Tonsil kiri: T4 (>75% orofaring)");
    expect(many).toContain("BMI:");
    expect(many).toContain(STATUS_GIZI_HEADING);
    expect(many).toMatch(/Gizi (buruk|kurang|baik|lebih)|Obesitas/);
    expect(text).not.toMatch(/kosong berarti normal/i);
    expect(text).not.toMatch(/dinyatakan eksplisit/i);
    expect(text).not.toMatch(/Klasifikasi status gizi/i);

    const hearing = pages.find((pageText) => pageText.includes("K4-01"))!;
    expect(hearing).toContain("Pendengaran: Tidak dilakukan.");
    expect(hearing).not.toMatch(/Pendengaran:.*Normal/);

    const timing = {
      students: 150,
      pdfPages: pages.length,
      htmlMs: Math.round(htmlMs),
      pdfMs: Math.round(pdfMs),
      totalMs: Math.round(performance.now() - started),
    };
    console.log(`BULK_PRINT ${JSON.stringify(timing)}`);
    expect(pages.length).toBe(150);
    expect(many).toContain("Gigi susu");
    expect(many).toContain("54");
    expect(many).toContain("85");
    expect(timing.pdfMs).toBeLessThan(120000);
  });
});