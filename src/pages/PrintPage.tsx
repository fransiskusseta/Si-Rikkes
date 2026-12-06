import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import type { Membership } from "../App";
import { errorText } from "../lib/api";
import { buildReports, type ReportExam, type ReportStudent } from "../lib/report/buildReport";
import { renderReportsHtml } from "../lib/report/renderReportHtml";
import { supabase } from "../lib/supabase";

export function PrintPage() {
  const { eventId, membership } = useOutletContext<{ eventId: string; membership: Membership }>();
  const [html, setHtml] = useState("");
  const [officialHtml, setOfficialHtml] = useState("");
  const [approvedIds, setApprovedIds] = useState<{ id: string; participantNo: string }[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [eventMeta, setEventMeta] = useState<{ name: string; event_date: string; location: string; institution_name: string; school_name: string | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [eventResult, peopleResult, examResult] = await Promise.all([
        supabase!.from("events").select("name, event_date, location, institution_name, school_name").eq("id", eventId).single(),
        supabase!.from("participants").select("id, participant_no, full_name, sex, event_classes(name, sort_order), event_groups(code)").eq("event_id", eventId),
        supabase!.from("examinations").select(`participant_id, status, outcome, normal_explicit, verified_at, recommendation, anjuran_text, not_done_reason,
          event_stations(code),
          general_results(weight_kg, height_cm, bmi, bmi_z, nutrition_label, nutrition_reason, complaint, physical_findings, other_findings),
          dental_tooth_status(fdi, presence),
          dental_findings(finding_code, location_type, fdi, sextant, anatomical_site, filling_has_caries, hygiene, malocclusion, lesion, detail),
          dental_exam_meta(index_status, dmft_d, dmft_m, dmft_f, dmft_total, perm_d, perm_m, perm_f, perm_total, index_note),
          ent_results(hearing_performed, hearing_method, hearing_right, hearing_left, hearing_impression, notes),
          ent_findings(code, side, detail),
          eye_results(method, distance_m, correction, visus_od, visus_os, refraction_performed, refraction_od, refraction_os, notes),
          eye_findings(code, side, detail)`).eq("event_id", eventId),
      ]);
      if (cancelled) return;
      if (eventResult.error || peopleResult.error || examResult.error) {
        const failure = eventResult.error || peopleResult.error || examResult.error;
        setMessage(failure ? errorText(failure) : "Gagal memuat laporan.");
        return;
      }
      setEventMeta(eventResult.data);
      const examsByPerson = new Map<string, ReportExam[]>();
      for (const row of (examResult.data ?? []) as Record<string, unknown>[]) {
        const station = asOne<{ code: string }>(row.event_stations)?.code;
        if (!station) continue;
        const meta = asOne<Record<string, number | string | null>>(row.dental_exam_meta);
        const general = asOne<Record<string, number | string | null>>(row.general_results);
        const ent = asOne<Record<string, unknown>>(row.ent_results);
        const eye = asOne<Record<string, unknown>>(row.eye_results);
        const list = examsByPerson.get(String(row.participant_id)) ?? [];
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
          } : null,
          dental: {
            teeth: ((row.dental_tooth_status as { fdi: number; presence: string }[]) ?? []),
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
        examsByPerson.set(String(row.participant_id), list);
      }
      const students: (ReportStudent & { id: string })[] = ((peopleResult.data ?? []) as Record<string, unknown>[]).map((person) => {
        const klass = asOne<{ name: string; sort_order: number }>(person.event_classes);
        const group = asOne<{ code: string }>(person.event_groups);
        return {
          id: String(person.id),
          participantNo: String(person.participant_no),
          fullName: String(person.full_name),
          className: klass?.name ?? "",
          classSort: klass?.sort_order ?? 0,
          groupCode: group?.code ?? "",
          sex: String(person.sex),
          exams: examsByPerson.get(String(person.id)) ?? [],
        };
      });
      const reports = buildReports(students);
      const approvedStudents = students.filter((student) => {
        const ready = ["umum", "gigi", "tht", "mata"].every((code) => {
          const exam = student.exams.find((item) => item.code === code);
          return exam && exam.verified && (exam.status === "selesai" || exam.status === "tidak_dilakukan");
        });
        return ready;
      });
      setApprovedIds(approvedStudents.map((student) => ({ id: student.id, participantNo: student.participantNo })));
      if (eventResult.data) {
        const eventInfo = {
          name: eventResult.data.name,
          eventDate: eventResult.data.event_date,
          location: eventResult.data.location,
          institutionName: eventResult.data.institution_name,
          schoolName: eventResult.data.school_name,
        };
        setHtml(renderReportsHtml(eventInfo, reports));
        setOfficialHtml(renderReportsHtml(eventInfo, buildReports(approvedStudents)));
      }
    })();
    return () => { cancelled = true; };
  }, [eventId]);

  if (!["admin", "petugas_cetak", "verifikator"].includes(membership.role)) {
    return <p>Cetak laporan hanya untuk petugas cetak, verifikator, atau admin.</p>;
  }

  async function printOfficial() {
    if (!eventMeta) return;
    const recorded: string[] = [];
    for (const person of approvedIds) {
      const { error } = await supabase!.rpc("record_print", { p_event_id: eventId, p_participant_id: person.id });
      if (error) {
        setMessage(`${errorText(error)} Berhasil dicatat sebelum gagal: ${recorded.join(", ") || "tidak ada"}.`);
        return;
      }
      recorded.push(person.participantNo);
    }
    setMessage(`Server mencatat ${recorded.length} laporan. Dialog cetak dibuka setelah itu.`);
    const frame = document.getElementById("print-frame") as HTMLIFrameElement | null;
    if (!frame) return;
    frame.onload = () => frame.contentWindow?.print();
    frame.srcdoc = officialHtml;
  }

  return (
    <div>
      <div className="card">
        <h2>Cetak laporan</h2>
        <p>{approvedIds.length} siswa sudah disahkan untuk cetak resmi. Pratinjau menampilkan semua siswa, termasuk yang belum diperiksa. Satu siswa mulai di halaman baru.</p>
        <p className="muted">Urutkan kertas menurut nomor besar di pojok sebelum memasukkan amplop. Jangan mencetak sebelum pratinjau dicek.</p>
        <div className="row">
          <button type="button" className="secondary" onClick={() => {
            const frame = document.getElementById("print-frame") as HTMLIFrameElement | null;
            if (!frame) return;
            frame.onload = () => frame.contentWindow?.print();
            frame.srcdoc = html;
          }}>Pratinjau / cetak draf</button>
          {(membership.role === "admin" || membership.role === "petugas_cetak") && (
            <button type="button" onClick={() => void printOfficial()}>Catat cetak resmi lalu cetak</button>
          )}
        </div>
        {message && <p>{message}</p>}
      </div>
      <iframe id="print-frame" title="Pratinjau laporan" style={{ width: "100%", minHeight: 720, border: "1px solid #ccc", background: "white" }} srcDoc={html} />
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
