import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import type { Membership } from "../App";
import { errorText, newMutationId, rpc } from "../lib/api";
import { buildReports, type ReportExam, type ReportStudent } from "../lib/report/buildReport";
import { renderReportsHtml } from "../lib/report/renderReportHtml";

export function PrintPage() {
  const { eventId, membership } = useOutletContext<{ eventId: string; membership: Membership }>();
  const [html, setHtml] = useState("");
  const [officialHtml, setOfficialHtml] = useState("");
  const [approvedIds, setApprovedIds] = useState<{ id: string; participantNo: string }[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [eventMeta, setEventMeta] = useState<{ name: string; event_date: string; location: string; institution_name: string; school_name: string | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const bundle = await rpc<{ event: { name: string; event_date: string; location: string; institution_name: string; school_name: string | null }; students: Record<string, unknown>[] }>("event_print_bundle", { p_event_id: eventId });
      if (cancelled) return;
      if (bundle.error || !bundle.data?.event) {
        setMessage(bundle.error ? errorText(bundle.error) : "Gagal memuat laporan.");
        setReady(true);
        return;
      }
      setEventMeta(bundle.data.event);
      const examsByPerson = new Map<string, ReportExam[]>();
      const people = bundle.data.students ?? [];
      for (const person of people) {
        for (const row of ((person.exams as Record<string, unknown>[]) ?? [])) {
        const station = String(row.code ?? "");
        if (!station) continue;
        const meta = asOne<Record<string, number | string | null>>(row.meta);
        const general = asOne<Record<string, number | string | null>>(row.general);
        const ent = asOne<Record<string, unknown>>(row.ent);
        const eye = asOne<Record<string, unknown>>(row.eye);
        const list = examsByPerson.get(String(person.id)) ?? [];
        list.push({
          code: station as ReportExam["code"],
          required: true,
          status: row.status as ReportExam["status"],
          outcome: row.outcome as ReportExam["outcome"],
          normalExplicit: Boolean(row.normal_explicit),
          verified: Boolean(row.verified_at),
          verifierName: null,
          recommendation: (row.recommendation as string | null) ?? null,
          anjuranText: (row.anjuran_text as string | null) ?? null,
          notDoneReason: (row.not_done_reason as string | null) ?? null,
          general: general ? {
            weightKg: num(general.weight_kg),
            heightCm: num(general.height_cm),
            bmi: num(general.bmi),
            bmiZ: num(general.bmi_z),
            nutritionLabel: str(general.nutrition_label),
            nutritionReason: str(general.nutrition_reason),
            complaint: str(general.complaint),
            physical: str(general.physical_findings),
            other: str(general.other_findings),
            sectionChoices: (general.section_choices && typeof general.section_choices === "object" ? general.section_choices as Record<string, string> : null),
          } : null,
          dental: {
            teeth: ((row.teeth as { fdi: number; presence: string }[]) ?? []),
            findings: ((row.dental_findings as Record<string, unknown>[]) ?? []).map((finding) => ({
              code: String(finding.finding_code),
              location: String(finding.location_type),
              fdi: finding.fdi as number | null,
              sextant: finding.sextant as string | null,
              site: finding.anatomical_site as string | null,
              fillingHasCaries: finding.filling_has_caries as boolean | null,
              hygiene: finding.hygiene as string | null,
              malocclusion: finding.malocclusion as string | null,
              lesion: finding.lesion as string | null,
              detail: finding.detail as string | null,
            })),
            indexStatus: (meta?.index_status as "tidak_tersedia" | "parsial" | "lengkap") ?? "tidak_tersedia",
            dmft: meta?.index_status === "lengkap" ? { d: Number(meta.dmft_d), m: Number(meta.dmft_m), f: Number(meta.dmft_f), total: Number(meta.dmft_total) } : null,
            DMFT: meta?.index_status === "lengkap" ? { d: Number(meta.perm_d), m: Number(meta.perm_m), f: Number(meta.perm_f), total: Number(meta.perm_total) } : null,
            indexNote: str(meta?.index_note),
          },
          ent: ent ? {
            hearingPerformed: Boolean(ent.hearing_performed),
            hearingMethod: str(ent.hearing_method),
            hearingRight: str(ent.hearing_right),
            hearingLeft: str(ent.hearing_left),
            hearingImpression: (ent.hearing_impression as "tidak_dilakukan" | "normal" | "kelainan") ?? "tidak_dilakukan",
            notes: str(ent.notes),
            findings: ((row.ent_findings as { code: string; side: string; detail: string | null }[]) ?? []),
          } : null,
          eye: eye ? {
            method: str(eye.method),
            distanceM: num(eye.distance_m),
            correction: str(eye.correction),
            visusOd: str(eye.visus_od),
            visusOs: str(eye.visus_os),
            refractionPerformed: Boolean(eye.refraction_performed),
            refractionOd: str(eye.refraction_od),
            refractionOs: str(eye.refraction_os),
            notes: str(eye.notes),
            findings: ((row.eye_findings as { code: string; side: string; detail: string | null }[]) ?? []),
          } : null,
        });
        examsByPerson.set(String(person.id), list);
        }
      }
      const students: (ReportStudent & { id: string })[] = people.map((person) => ({
        id: String(person.id),
        participantNo: String(person.participant_no),
        fullName: String(person.full_name),
        className: String(person.class_name ?? ""),
        classSort: Number(person.class_sort ?? 0),
        groupCode: String(person.group_code ?? ""),
        sex: String(person.sex),
        exams: examsByPerson.get(String(person.id)) ?? [],
      }));
      const reports = buildReports(students);
      const approvedStudents = students.filter((student) => {
        const ready = ["umum", "gigi", "tht", "mata"].every((code) => {
          const exam = student.exams.find((item) => item.code === code);
          return exam && exam.verified && (exam.status === "selesai" || exam.status === "tidak_dilakukan");
        });
        return ready;
      });
      setApprovedIds(approvedStudents.map((student) => ({ id: student.id, participantNo: student.participantNo })));
      {
        const eventInfo = {
          name: bundle.data.event.name,
          eventDate: bundle.data.event.event_date,
          location: bundle.data.event.location,
          institutionName: bundle.data.event.institution_name,
          schoolName: bundle.data.event.school_name,
        };
        setHtml(renderReportsHtml(eventInfo, reports));
        setOfficialHtml(renderReportsHtml(eventInfo, buildReports(approvedStudents)));
        setReady(true);
      }
    })();
    return () => { cancelled = true; };
  }, [eventId, attempt]);

  if (!["admin", "petugas_cetak", "verifikator"].includes(membership.role)) {
    return <p>Cetak laporan hanya untuk petugas cetak, verifikator, atau admin.</p>;
  }

  async function printOfficial() {
    if (!eventMeta || printing) return;
    setPrinting(true);
    setMessage(`Mencatat ${approvedIds.length} laporan…`);
    const result = await rpc<{ ok?: boolean; count?: number }>("record_prints", {
      p_event_id: eventId,
      p_participant_ids: approvedIds.map((person) => person.id),
      p_mutation_id: newMutationId(),
    });
    setPrinting(false);
    if (result.error || result.data?.ok !== true) {
      setMessage(`${errorText(result.error ?? { message: "Server tidak mengonfirmasi pencatatan." })} Tidak ada laporan yang dicatat.`);
      return;
    }
    setMessage(`Server mencatat ${result.data.count ?? approvedIds.length} laporan. Dialog cetak dibuka setelah itu.`);
    const frame = document.getElementById("print-frame") as HTMLIFrameElement | null;
    if (!frame) return;
    frame.onload = () => frame.contentWindow?.print();
    frame.srcdoc = officialHtml;
  }

  return (
    <div>
      <div className="card">
        <h2>Cetak laporan</h2>
        {!ready && <p role="status">Memuat…</p>}
        {ready && <p>{approvedIds.length} siswa sudah disahkan untuk cetak resmi. Pratinjau menampilkan semua siswa, termasuk yang belum diperiksa. Satu siswa mulai di halaman baru.</p>}
        <p className="muted">Urutkan kertas menurut nomor besar di pojok sebelum memasukkan amplop. Jangan mencetak sebelum pratinjau dicek.</p>
        <div className="row">
          <button type="button" className="secondary" onClick={() => {
            const frame = document.getElementById("print-frame") as HTMLIFrameElement | null;
            if (!frame) return;
            frame.onload = () => frame.contentWindow?.print();
            frame.srcdoc = html;
          }}>Pratinjau / cetak draf</button>
          {(membership.role === "admin" || membership.role === "petugas_cetak") && (
            <button type="button" disabled={printing || !ready} onClick={() => void printOfficial()}>Catat cetak resmi lalu cetak</button>
          )}
        </div>
        {message && <p role="alert">{message} {ready && !html && <button type="button" onClick={() => { setMessage(null); setReady(false); setAttempt((value) => value + 1); }}>Coba lagi</button>}</p>}
      </div>
      {ready && <iframe id="print-frame" title="Pratinjau laporan" style={{ width: "100%", minHeight: 720, border: "1px solid #ccc", background: "white" }} srcDoc={html} />}
    </div>
  );
}

function asOne<T>(value: unknown): T | null {
  if (value == null) return null;
  if (Array.isArray(value)) return (value[0] as T | undefined) ?? null;
  return value as T;
}
function num(value: unknown): number | null {
  if (value == null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}
function str(value: unknown): string | null {
  return value == null ? null : String(value);
}
