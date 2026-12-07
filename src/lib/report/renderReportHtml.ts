import { formatDateId } from "./labels";
import type { BuiltReport, ReportEvent, ReportSheet } from "./buildReport";

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    const map: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    return map[char] ?? char;
  });
}

function sheetHtml(event: ReportEvent, sheet: ReportSheet): string {
  const sections = sheet.sections
    .map(
      (section) => `<section class="block">
        <h2>${esc(section.title)}</h2>
        <p class="state">${esc(section.stateLabel)}</p>
        ${section.chartHtml ?? ""}
        <ul>${section.lines.map((line) => `<li>${esc(line)}</li>`).join("")}</ul>
      </section>`,
    )
    .join("");
  const disclaimer = sheet.showDisclaimer
    ? `<p class="disclaimer">Hasil ini adalah skrining kesehatan, bukan diagnosis pasti. "Belum diperiksa" berarti pos tersebut belum dilakukan. Jangan diartikan sebagai tidak ada kelainan. Serahkan lembar ini dalam amplop tertutup melalui wali kelas.</p>`
    : "";
  return `<table class="sheet" data-participant="${esc(sheet.participantNo)}" data-class="${esc(sheet.className)}" data-continued="${sheet.continued ? "true" : "false"}">
    <thead><tr><td>
      <header class="idbar">
        <div>
          <p class="org">${esc(event.institutionName)}</p>
          <h1>Laporan skrining kesehatan</h1>
          <p class="meta">${esc(event.schoolName ?? event.name)} · ${esc(formatDateId(event.eventDate))} · ${esc(event.location)}</p>
        </div>
        <p class="badge">${esc(sheet.participantNo)}</p>
      </header>
      <p class="who"><strong>${esc(sheet.fullName)}</strong> · Kelas ${esc(sheet.className)} · Kelompok ${esc(sheet.groupCode)} · Nomor peserta ${esc(sheet.participantNo)}${sheet.continued ? " · lanjutan" : ""}</p>
    </td></tr></thead>
    <tbody><tr><td>
      ${sections}
      ${disclaimer}
    </td></tr></tbody>
  </table>`;
}

export function renderReportsHtml(event: ReportEvent, reports: BuiltReport[]): string {
  const body = reports.flatMap((report) => report.sheets.map((sheet) => sheetHtml(event, sheet))).join("\n");
  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8" />
<title>Laporan skrining ${esc(event.schoolName ?? event.name)}</title>
<style>
  @page { size: A4; margin: 8mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: Arial, sans-serif; color: #1a1a1a; font-size: 9pt; line-height: 1.2; }
  table.sheet { width: 100%; border-collapse: collapse; page-break-after: always; break-after: page; }
  table.sheet:last-child { page-break-after: auto; break-after: auto; }
  thead { display: table-header-group; }
  td { vertical-align: top; }
  .idbar { display: flex; justify-content: space-between; gap: 8px; border-bottom: 2px solid #0f6e56; padding-bottom: 4px; }
  .org { margin: 0; font-size: 8.5pt; letter-spacing: 0.02em; color: #0f6e56; }
  h1 { margin: 0; font-size: 13pt; }
  .meta, .who { margin: 2px 0 6px; }
  .badge { margin: 0; font-size: 14pt; font-weight: 700; border: 1.5px solid #0f6e56; padding: 4px 8px; align-self: flex-start; }
  h2 { margin: 4px 0 0; font-size: 10pt; }
  .state { margin: 0 0 1px; font-weight: 700; }
  ul { margin: 0 0 3px 14px; padding: 0; }
  li { margin: 0; }
  .disclaimer { margin-top: 4px; font-size: 9pt; color: #333; }
  .mini-chart { font-size: 9pt; line-height: 1.15; margin: 2px 0 3px; color: #1a1a1a; }
  .mini-chart .arch { display: grid; grid-template-columns: repeat(16, minmax(0, 1fr)); gap: 1px; }
  .mini-chart .bad { color: #8d1d32; font-weight: 700; }
  .mini-chart .legend { margin: 1px 0 0; font-size: 9pt; }
</style>
</head>
<body>
${body}
</body>
</html>`;
}

export function sheetCount(reports: BuiltReport[]): number {
  return reports.reduce((sum, report) => sum + report.sheets.length, 0);
}
