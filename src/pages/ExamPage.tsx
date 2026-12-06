import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useOutletContext, useParams } from "react-router-dom";
import type { Membership } from "../App";
import { Odontogram } from "../components/Odontogram";
import { SaveNotice } from "../components/SaveNotice";
import { authToken, errorText, newMutationId, rpc, type RpcResult, type SaveState } from "../lib/api";
import { timed } from "../lib/perf";
import { examEntryTarget, installedGate, isSessionFailure, loginPath, useClearOnSignOut, viewEpoch, whenAccessToken } from "../lib/sessionGate";
import type { DentalFinding, Hygiene } from "../lib/clinical/odontogram";
import { anthropometryView, STATUS_GIZI_HEADING } from "../lib/clinical/bmiForAge";
import { chartRows } from "../lib/clinical/fdi";
import {
  deriveSimple,
  deriveTht,
  EAR_CHIPS,
  hearingPayload,
  NOSE_CHIPS,
  suggestAnjuran,
  thtFindings,
  thtSummary,
  type Choice,
  type HearingChoice,
  type HearingEar,
  type ThtState,
  type TonsilGrade,
  tonsilGradeFromCode,
} from "../lib/clinical/tapExam";
import { TonsilGrades } from "../components/TonsilGrade";
import { anjuranLabel, examStatusLabel, FINDING_LABEL } from "../lib/report/labels";
import { cachedEvent, examKnown, rememberExam, studentById } from "../lib/sessionCache";
import { isValidVisus, validateAnthropometry } from "../lib/clinical/validation";
import { supabase } from "../lib/supabase";

interface ExamBundle {
  id: string;
  version: number;
  status: string;
  outcome: string;
  recommendation: string | null;
  anjuran_text: string | null;
  normal_explicit: boolean;
  verified_at: string | null;
  not_done_reason: string | null;
  general: { weight_kg: number | null; height_cm: number | null; bmi: number | null; bmi_z: number | null; nutrition_label: string | null; nutrition_reason: string | null; complaint: string | null; physical_findings: string | null; other_findings: string | null } | null;
  teeth: { fdi: number; presence: string }[];
  findings: DentalFinding[];
  meta: { explicit_normal_recorded: boolean; protocol_complete: boolean; index_status: string; dmft_total: number | null; perm_total: number | null; index_note: string | null; section_choices: Record<string, string> | null } | null;
  ent: { hearing_performed: boolean; hearing_method: string | null; hearing_right: string | null; hearing_left: string | null; hearing_impression: string; notes: string | null; section_choices: Record<string, string> | null } | null;
  entFindings: { id: string; code: string; side: string; detail: string | null }[];
  eye: { method: string | null; distance_m: number | null; correction: string | null; visus_od: string | null; visus_os: string | null; notes: string | null; section_choices: Record<string, string> | null } | null;
  eyeFindings: { id: string; code: string; side: string; detail: string | null }[];
}

function first<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? value[0] ?? null : value;
}

interface StudentRow {
  full_name: string;
  participant_no: string;
  sex: string | null;
  birth_date: string | null;
  event_classes: { name: string } | { name: string }[] | null;
  events: { event_date: string } | { event_date: string }[] | null;
}

function readStudent(row: StudentRow) {
  const klass = row.event_classes;
  const event = first(row.events);
  return {
    full_name: row.full_name,
    participant_no: row.participant_no,
    className: Array.isArray(klass) ? klass[0]?.name ?? "" : klass?.name ?? "",
    sex: row.sex,
    birthDate: row.birth_date,
    eventDate: event?.event_date ?? null,
  };
}

export function ExamPage() {
  const { membership } = useOutletContext<{ eventId: string; membership: Membership }>();
  const { eventId = "", participantId = "", station = "" } = useParams();
  const location = useLocation();
  const routeConfirmed = Boolean((location.state as { confirmed?: boolean } | null)?.confirmed);
  const [accepted, setAccepted] = useState(routeConfirmed);
  const [student, setStudent] = useState<{ full_name: string; participant_no: string; className: string; sex: string | null; birthDate: string | null; eventDate: string | null } | null>(null);
  const [exam, setExam] = useState<ExamBundle | null>(null);
  const [examLoaded, setExamLoaded] = useState(false);
  const [save, setSave] = useState<SaveState>("idle");
  const [detail, setDetail] = useState<string | undefined>();
  const currentStudent = useRef(participantId);
  currentStudent.current = participantId;
  const wrongStation = examEntryTarget(membership.role, membership.stationCode, eventId, station);
  useClearOnSignOut(() => {
    setStudent(null);
    setExam(null);
    setExamLoaded(false);
    setSave("idle");
    setDetail(undefined);
    setAccepted(false);
  });

  const writable = membership.role === "petugas" && membership.stationCode === station;

  async function load() {
    const seen = viewEpoch();
    const gate = installedGate();
    if (viewEpoch() !== seen) return;
    if (!supabase || !gate) {
      setDetail(errorText({ code: "401", message: "session_missing" }));
      setSave("error");
      setExamLoaded(true);
      return;
    }
    const outcome = await whenAccessToken(gate, async () => authToken(), async (token) => {
      await loadAuthenticated(token);
    });
    if (viewEpoch() !== seen) return;
    if (outcome === "blocked") {
      setDetail(errorText({ code: "401", message: "session_missing" }));
      setSave("error");
      setExamLoaded(true);
    }
  }

  async function loadAuthenticated(token: string) {
    const client = supabase;
    if (!client) return;
    const seen = viewEpoch();
    const cachedStudent = studentById(eventId, participantId);
    const eventDate = cachedEvent(eventId)?.eventDate ?? null;
    if (cachedStudent) {
      setStudent({
        full_name: cachedStudent.fullName,
        participant_no: cachedStudent.participantNo,
        className: cachedStudent.className,
        sex: cachedStudent.sex,
        birthDate: cachedStudent.birthDate,
        eventDate,
      });
    } else {
      const person = await timed("select participant", () => client.from("participants").select("full_name, participant_no, sex, birth_date, event_classes(name), events(event_date)").eq("id", participantId).setHeader("Authorization", `Bearer ${token}`).maybeSingle());
      if (viewEpoch() !== seen) return;
      if (person.error && isSessionFailure(person.error)) {
        setDetail(errorText(person.error));
        setSave("error");
        setExamLoaded(true);
        return;
      }
      if (person.data) setStudent(readStudent(person.data as StudentRow));
    }
    if (writable && !examKnown(eventId, participantId, station)) {
      const ensured = await rpc("ensure_examination", { p_participant_id: participantId, p_station_code: station });
      if (viewEpoch() !== seen) return;
      if (ensured.error || !ensured.data?.ok) {
        setDetail(errorText(ensured.error));
        setSave("error");
        setExamLoaded(true);
        return;
      }
    }
    const { data, error } = await timed("select examination", () => client
      .from("examinations")
      .select(`id, version, status, outcome, recommendation, anjuran_text, normal_explicit, verified_at, not_done_reason,
        event_stations(code),
        general_results(weight_kg, height_cm, bmi, bmi_z, nutrition_label, nutrition_reason, complaint, physical_findings, other_findings),
        dental_tooth_status(fdi, presence),
        dental_findings(id, finding_code, location_type, fdi, sextant, anatomical_site, filling_has_caries, hygiene, malocclusion, lesion, detail),
        dental_exam_meta(explicit_normal_recorded, protocol_complete, index_status, dmft_total, perm_total, index_note, section_choices),
        ent_results(hearing_performed, hearing_method, hearing_right, hearing_left, hearing_impression, notes, section_choices),
        ent_findings(id, code, side, detail),
        eye_results(method, distance_m, correction, visus_od, visus_os, notes, section_choices),
        eye_findings(id, code, side, detail)`)
      .eq("participant_id", participantId)
      .setHeader("Authorization", `Bearer ${token}`));
    if (viewEpoch() !== seen) return;
    if (error) {
      setDetail(errorText(error));
      setSave("error");
      setExamLoaded(true);
      return;
    }
    const rows = (data ?? []) as Record<string, unknown>[];
    const row = rows.find((item) => {
      const code = first(item.event_stations as { code: string } | { code: string }[]);
      return code?.code === station;
    });
    if (!row) {
      setExam(null);
      setExamLoaded(true);
      return;
    }
    const findings = ((row.dental_findings as Record<string, unknown>[]) ?? []).map((finding) => ({
      id: String(finding.id),
      code: finding.finding_code as DentalFinding["code"],
      location: finding.location_type as DentalFinding["location"],
      fdi: finding.fdi as number | null,
      sextant: finding.sextant as string | null,
      site: finding.anatomical_site as string | null,
      fillingHasCaries: finding.filling_has_caries as boolean | null,
      hygiene: finding.hygiene as DentalFinding["hygiene"],
      malocclusion: finding.malocclusion as DentalFinding["malocclusion"],
      lesion: finding.lesion as DentalFinding["lesion"],
      detail: finding.detail as string | null,
    }));
    setExam({
      id: String(row.id),
      version: Number(row.version),
      status: String(row.status),
      outcome: String(row.outcome),
      recommendation: (row.recommendation as string | null) ?? null,
      anjuran_text: (row.anjuran_text as string | null) ?? null,
      normal_explicit: Boolean(row.normal_explicit),
      verified_at: (row.verified_at as string | null) ?? null,
      not_done_reason: (row.not_done_reason as string | null) ?? null,
      general: first(row.general_results as ExamBundle["general"]),
      teeth: (row.dental_tooth_status as { fdi: number; presence: string }[]) ?? [],
      findings,
      meta: first(row.dental_exam_meta as ExamBundle["meta"]),
      ent: first(row.ent_results as ExamBundle["ent"]),
      entFindings: (row.ent_findings as ExamBundle["entFindings"]) ?? [],
      eye: first(row.eye_results as ExamBundle["eye"]),
      eyeFindings: (row.eye_findings as ExamBundle["eyeFindings"]) ?? [],
    });
    setExamLoaded(true);
    rememberExam(eventId, participantId, station);
  }

  useEffect(() => {
    setAccepted(routeConfirmed);
  }, [participantId, routeConfirmed]);

  useEffect(() => {
    if (wrongStation) return;
    let cancel = false;
    void (async () => {
      const seen = viewEpoch();
      const known = studentById(eventId, participantId);
      if (known) {
        if (!cancel) {
          setStudent({
            full_name: known.fullName,
            participant_no: known.participantNo,
            className: known.className,
            sex: known.sex,
            birthDate: known.birthDate,
            eventDate: cachedEvent(eventId)?.eventDate ?? null,
          });
        }
        return;
      }
      const client = supabase;
      const token = await authToken();
      if (cancel || viewEpoch() !== seen || !token || !client) return;
      const person = await timed("select participant", () => client.from("participants").select("full_name, participant_no, sex, birth_date, event_classes(name), events(event_date)").eq("id", participantId).setHeader("Authorization", `Bearer ${token}`).maybeSingle());
      if (cancel || viewEpoch() !== seen) return;
      if (person.error) {
        setDetail(errorText(person.error));
        setSave("error");
        return;
      }
      if (!person.data) return;
      setStudent(readStudent(person.data as StudentRow));
    })();
    return () => {
      cancel = true;
    };
  }, [participantId, wrongStation]);

  useEffect(() => {
    if (!accepted || wrongStation) return;
    setExamLoaded(false);
    void load();
  }, [participantId, station, accepted, wrongStation]);

  function commit(studentAtStart: string, pending: Promise<{ data: RpcResult | null; error: { message?: string; code?: string } | null }>) {
    setSave("saving");
    void pending.then((result) => after(studentAtStart, result));
  }

  async function after(studentAtStart: string, result: { data: RpcResult | null; error: { message?: string; code?: string } | null }) {
    const seen = viewEpoch();
    if (studentAtStart !== currentStudent.current) {
      setSave("stale");
      return;
    }
    if (result.error || result.data?.ok !== true) {
      setSave("error");
      setDetail(errorText(result.error ?? { message: "Server tidak mengonfirmasi simpanan." }));
      return;
    }
    await load();
    if (viewEpoch() !== seen || studentAtStart !== currentStudent.current) {
      setSave("stale");
      return;
    }
    setSave("saved");
    setDetail(undefined);
  }

  async function persistChain(steps: Array<(version: number) => Promise<{ data: RpcResult | null; error: { message?: string; code?: string } | null }>>) {
    if (!exam) return;
    const studentAtStart = participantId;
    setSave("saving");
    let version = exam.version;
    for (const step of steps) {
      const result = await step(version);
      if (studentAtStart !== currentStudent.current) {
        setSave("stale");
        return;
      }
      if (result.error || result.data?.ok !== true) {
        setSave("error");
        setDetail(errorText(result.error ?? { message: "Server tidak mengonfirmasi simpanan." }));
        return;
      }
      if (typeof result.data.version === "number") version = result.data.version;
    }
    await load();
    if (studentAtStart !== currentStudent.current) {
      setSave("stale");
      return;
    }
    setSave("saved");
    setDetail(undefined);
  }

  if (wrongStation) return <Navigate to={wrongStation} replace />;

  if (!accepted) {
    return (
      <div className="card">
        <h2>Konfirmasi identitas</h2>
        {student ? <p><strong>{student.full_name}</strong> · {student.participant_no} · kelas {student.className}</p> : <p>Memuat identitas…</p>}
        <p>Jangan membuka formulir sebelum nama dan kelas sesuai dengan siswa di depan Anda.</p>
        {detail && (
          <p role="alert">
            {detail}
            {detail.includes("Sesi berakhir") && <> <Link to={loginPath(`${location.pathname}${location.search}`)}>Masuk lagi</Link></>}
          </p>
        )}
        <button type="button" disabled={!student} onClick={() => setAccepted(true)}>Identitas sesuai</button>
      </div>
    );
  }

  if (membership.role === "petugas" && membership.stationCode !== station) {
    return <p>Pos ini bukan pos Anda.</p>;
  }
  if (!exam) {
    if (save === "error") {
      return (
        <p role="alert">
          {detail}
          {detail?.includes("Sesi berakhir") && <> <Link to={loginPath(`${location.pathname}${location.search}`)}>Masuk lagi</Link></>}
        </p>
      );
    }
    if (!examLoaded) return <p role="status">Memuat pemeriksaan…</p>;
    return <p role="alert">Belum ada pemeriksaan pada pos ini. Baris dibuat saat akun petugas pos mulai mengisi.</p>;
  }

  const readOnly = !writable;
  const measure = validateAnthropometry(exam.general?.weight_kg ?? null, exam.general?.height_cm ?? null);

  return (
    <div>
      <div className="card">
        <h2>{student?.full_name} · {student?.participant_no} · kelas {student?.className}</h2>
        <p>Pos {station}. Status: <strong>{examStatusLabel(exam.status, exam.outcome)}</strong>. {exam.verified_at ? "Sudah disahkan." : "Belum disahkan."} Versi {exam.version}.</p>
        <SaveNotice state={save} detail={detail} />
      </div>
      {station === "umum" && <GeneralForm exam={exam} readOnly={readOnly} warnings={measure.warnings} sex={student?.sex ?? null} birthDate={student?.birthDate ?? null} eventDate={student?.eventDate ?? null} onSave={(steps) => void persistChain(steps)} />}
      {station === "gigi" && (
        <Odontogram
          teeth={exam.teeth}
          findings={exam.findings}
          disabled={readOnly || save === "saving"}
          explicitNormal={Boolean(exam.meta?.explicit_normal_recorded)}
          protocolComplete={Boolean(exam.meta?.protocol_complete)}
          indexLabel={exam.meta ? `Indeks: ${exam.meta.index_status}. dmft ${exam.meta.dmft_total ?? "—"} / DMFT ${exam.meta.perm_total ?? "—"}. ${exam.meta.index_note ?? ""}` : "Indeks: tidak tersedia."}
          onAdd={(finding) => {
            setSave("saving");
            void commit(participantId, rpc("save_dental_finding", {
              p_examination_id: exam.id,
              p_expected_version: exam.version,
              p_mutation_id: newMutationId(),
              p_finding: {
                code: finding.code,
                location: finding.location,
                fdi: finding.fdi ?? null,
                sextant: finding.sextant ?? null,
                site: finding.site ?? null,
                filling_has_caries: finding.fillingHasCaries ?? null,
                hygiene: finding.hygiene ?? null,
                malocclusion: finding.malocclusion ?? null,
                lesion: finding.lesion ?? null,
                detail: finding.detail ?? null,
              },
            }));
          }}
          onDelete={(id) => {
            setSave("saving");
            void commit(participantId, rpc("delete_dental_finding", {
              p_finding_id: id,
              p_expected_version: exam.version,
              p_mutation_id: newMutationId(),
            }));
          }}
          onPresence={(fdi, presence) => {
            setSave("saving");
            void commit(participantId, rpc("save_tooth_status", {
              p_examination_id: exam.id,
              p_expected_version: exam.version,
              p_mutation_id: newMutationId(),
              p_fdi: fdi,
              p_presence: presence,
            }));
          }}
          onHygiene={(hygiene: Hygiene) => {
            setSave("saving");
            void commit(participantId, rpc("set_oral_hygiene", {
              p_examination_id: exam.id,
              p_expected_version: exam.version,
              p_mutation_id: newMutationId(),
              p_hygiene: hygiene,
            }));
          }}
          onProtocol={(complete) => {
            setSave("saving");
            void commit(participantId, rpc("set_protocol_complete", {
              p_examination_id: exam.id,
              p_expected_version: exam.version,
              p_mutation_id: newMutationId(),
              p_complete: complete,
            }));
          }}
          onExplicit={(fdis) => {
            setSave("saving");
            void commit(participantId, rpc("record_explicit_normal", {
              p_examination_id: exam.id,
              p_expected_version: exam.version,
              p_mutation_id: newMutationId(),
              p_fdis: fdis,
            }));
          }}
        />
      )}
      {station === "gigi" && (
        <GigiStatus
          exam={exam}
          readOnly={readOnly}
          onSave={(steps) => void persistChain(steps)}
        />
      )}
      {station === "tht" && <EntForm exam={exam} readOnly={readOnly} onSave={(steps) => void persistChain(steps)} />}
      {station === "mata" && <EyeForm exam={exam} readOnly={readOnly} onSave={(steps) => void persistChain(steps)} />}
      <Workflow exam={exam} readOnly={readOnly} canVerify={membership.role === "verifikator" || membership.role === "admin"} onSave={(payload) => commit(participantId, payload)} />
    </div>
  );
}

function GeneralForm(props: {
  exam: ExamBundle;
  readOnly: boolean;
  warnings: string[];
  sex: string | null;
  birthDate: string | null;
  eventDate: string | null;
  onSave: (steps: Array<(version: number) => Promise<{ data: RpcResult | null; error: { message?: string; code?: string } | null }>>) => void;
}) {
  const [weight, setWeight] = useState(props.exam.general?.weight_kg?.toString() ?? "");
  const [height, setHeight] = useState(props.exam.general?.height_cm?.toString() ?? "");
  const [complaint, setComplaint] = useState(props.exam.general?.complaint ?? "");
  const [keluhanChoice, setKeluhanChoice] = useState<Choice>(props.exam.general?.complaint ? (props.exam.general.complaint === "Tidak ada keluhan" ? "normal" : "abnormal") : "unset");
  const [physical, setPhysical] = useState(props.exam.general?.physical_findings ?? "");
  const [fisikChoice, setFisikChoice] = useState<Choice>(props.exam.general?.physical_findings ? (props.exam.general.physical_findings === "Tidak ada kelainan" ? "normal" : "abnormal") : "unset");
  const [umumGaps, setUmumGaps] = useState<string[]>([]);
  const [other, setOther] = useState(props.exam.general?.other_findings ?? "");
  const check = validateAnthropometry(weight === "" ? null : Number(weight), height === "" ? null : Number(height));
  const saved = props.exam.general;
  const view = anthropometryView({
    weightText: weight,
    heightText: height,
    sex: props.sex,
    birthDate: props.birthDate,
    eventDate: props.eventDate,
    saved: saved
      ? {
          weightKg: saved.weight_kg,
          heightCm: saved.height_cm,
          bmi: saved.bmi,
          bmiZ: saved.bmi_z,
          label: saved.nutrition_label,
          reason: saved.nutrition_reason,
        }
      : null,
  });
  return (
    <form className="card" onSubmit={(event) => {
      event.preventDefault();
      const derived = deriveSimple({
        sections: [
          { name: "Berat", choice: weight.trim() && check.ok ? "normal" : "unset" },
          { name: "Tinggi", choice: height.trim() && check.ok ? "normal" : "unset" },
          { name: "Keluhan", choice: keluhanChoice === "abnormal" && !complaint.trim() ? "unset" : keluhanChoice },
          { name: "Pemeriksaan fisik", choice: fisikChoice === "abnormal" && !physical.trim() ? "unset" : fisikChoice },
        ],
        abnormal: false,
      });
      if (!check.ok || derived.outcome == null) {
        setUmumGaps(derived.empty);
        return;
      }
      setUmumGaps([]);
      props.onSave([
        (version) => rpc("save_station_visit", {
          p_examination_id: props.exam.id,
          p_expected_version: version,
          p_mutation_id: newMutationId(),
          p_outcome: derived.outcome,
          p_recommendation: derived.outcome === "normal" ? "Tidak perlu tindak lanjut" : "Perlu evaluasi sesuai temuan",
          p_normal_explicit: derived.outcome === "normal",
          p_payload: {
            station: "umum",
            weight: weight === "" ? null : Number(weight),
            height: height === "" ? null : Number(height),
            complaint,
            physical,
            other,
            sections: { keluhan: keluhanChoice, fisik: fisikChoice },
          },
        }),
      ]);
    }}>
      <h3>Umum</h3>
      <label>Berat (kg)<input inputMode="decimal" value={weight} disabled={props.readOnly} onChange={(event) => setWeight(event.target.value)} /></label>
      <label>Tinggi (cm)<input inputMode="decimal" value={height} disabled={props.readOnly} onChange={(event) => setHeight(event.target.value)} /></label>
      <label>IMT/BMI (kg/m²)<input readOnly aria-label="IMT" value={view.bmiText} /></label>
      <label>z IMT/U<input readOnly aria-label="z IMT/U" value={view.zText} /></label>
      <p><strong>{STATUS_GIZI_HEADING}</strong><br />{view.statusText}</p>
      {check.errors.map((item) => <p key={item} className="danger">{item}</p>)}
      {props.warnings.map((item) => <p key={item} className="warn">{item}</p>)}
      <h4>Keluhan</h4>
      <div className="tap-pair">
        <button type="button" className={keluhanChoice === "normal" ? "on-normal" : ""} disabled={props.readOnly} onClick={() => { setKeluhanChoice("normal"); setComplaint("Tidak ada keluhan"); }}>Normal</button>
        <button type="button" className={keluhanChoice === "abnormal" ? "on-abnormal" : ""} disabled={props.readOnly} onClick={() => { setKeluhanChoice("abnormal"); setComplaint((current) => current === "Tidak ada keluhan" ? "" : current); }}>Ada kelainan</button>
      </div>
      {keluhanChoice === "abnormal" && <label>Keluhan<textarea value={complaint} disabled={props.readOnly} onChange={(event) => setComplaint(event.target.value)} /></label>}
      <h4>Pemeriksaan fisik</h4>
      <div className="tap-pair">
        <button type="button" className={fisikChoice === "normal" ? "on-normal" : ""} disabled={props.readOnly} onClick={() => { setFisikChoice("normal"); setPhysical("Tidak ada kelainan"); }}>Normal</button>
        <button type="button" className={fisikChoice === "abnormal" ? "on-abnormal" : ""} disabled={props.readOnly} onClick={() => { setFisikChoice("abnormal"); setPhysical((current) => current === "Tidak ada kelainan" ? "" : current); }}>Ada kelainan</button>
      </div>
      {fisikChoice === "abnormal" && <label>Pemeriksaan fisik<textarea value={physical} disabled={props.readOnly} onChange={(event) => setPhysical(event.target.value)} /></label>}
      <label>Catatan<textarea value={other} disabled={props.readOnly} onChange={(event) => setOther(event.target.value)} /></label>
      {umumGaps.length > 0 && <p role="alert">Masih kosong: {umumGaps.join(", ")}.</p>}
      <button type="submit" disabled={props.readOnly || !check.ok}>Simpan</button>
    </form>
  );
}

function choiceFromSide(findings: { code: string; side: string }[], side: "kanan" | "kiri", codes: string[], completed: boolean): Choice {
  if (findings.some((item) => codes.includes(item.code) && (item.side === side || item.side === "bilateral"))) return "abnormal";
  if (completed) return "normal";
  return "unset";
}

function EntForm(props: {
  exam: ExamBundle;
  readOnly: boolean;
  onSave: (steps: Array<(version: number) => Promise<{ data: RpcResult | null; error: { message?: string; code?: string } | null }>>) => void;
}) {
  const completed = props.exam.status === "selesai";
  const sections = props.exam.ent?.section_choices ?? {};
  const earCodes = [...EAR_CHIPS.map((item) => item.code), "kelainan_liang", "kelainan_membran"];
  const marked = (key: string, fallback: Choice): Choice => sections[key] === "normal" || sections[key] === "abnormal" ? sections[key] : fallback;
  const initialTonsil = (side: "kanan" | "kiri"): TonsilGrade | null => {
    const found = props.exam.entFindings.find((item) => item.side === side && tonsilGradeFromCode(item.code) != null);
    return found ? tonsilGradeFromCode(found.code) : null;
  };
  const methodRaw = props.exam.ent?.hearing_method ?? "";
  const methodKind: ThtState["method"] = methodRaw === "tes bisik" || methodRaw === "garpu tala" ? methodRaw : methodRaw ? "lainnya" : "";
  const [ear, setEar] = useState<{ kanan: Choice; kiri: Choice }>({
    kanan: marked("telinga_kanan", choiceFromSide(props.exam.entFindings, "kanan", earCodes, completed && props.exam.outcome === "normal")),
    kiri: marked("telinga_kiri", choiceFromSide(props.exam.entFindings, "kiri", earCodes, completed && props.exam.outcome === "normal")),
  });
  const [earFindings, setEarFindings] = useState(props.exam.entFindings.filter((item) => earCodes.includes(item.code) && (item.side === "kanan" || item.side === "kiri")).map((item) => ({ code: item.code, side: item.side as "kanan" | "kiri" })));
  const [hearing, setHearing] = useState<HearingChoice>(props.exam.ent ? (props.exam.ent.hearing_performed ? "ya" : "tidak") : "unset");
  const [method, setMethod] = useState<ThtState["method"]>(methodKind);
  const [methodNote, setMethodNote] = useState(methodRaw.startsWith("lainnya:") ? methodRaw.slice("lainnya:".length).trim() : methodKind === "lainnya" ? methodRaw : "");
  const hearSide = (value: string | null): HearingEar => value === "normal" || value === "curiga_gangguan" ? value : "unset";
  const [hear, setHear] = useState<{ kanan: HearingEar; kiri: HearingEar }>({
    kanan: hearSide(props.exam.ent?.hearing_right ?? null),
    kiri: hearSide(props.exam.ent?.hearing_left ?? null),
  });
  const [nose, setNose] = useState<Choice>(marked("hidung", props.exam.entFindings.some((item) => item.side === "hidung") ? "abnormal" : completed && props.exam.outcome === "normal" ? "normal" : "unset"));
  const [noseFindings, setNoseFindings] = useState(props.exam.entFindings.filter((item) => item.side === "hidung").map((item) => item.code));
  const [tonsil, setTonsil] = useState<{ kanan: TonsilGrade | null; kiri: TonsilGrade | null }>({ kanan: initialTonsil("kanan"), kiri: initialTonsil("kiri") });
  const [throatFindings, setThroatFindings] = useState(props.exam.entFindings.filter((item) => item.code === "faringitis" || (item.code === "lainnya" && item.side === "tenggorok")).map((item) => item.code));
  const [notes, setNotes] = useState(props.exam.ent?.notes ?? "");
  const [anjuran, setAnjuran] = useState(props.exam.anjuran_text || props.exam.recommendation || "");
  const [anjuranEdited, setAnjuranEdited] = useState(Boolean(props.exam.anjuran_text));
  const [gaps, setGaps] = useState<string[]>([]);
  const state: ThtState = { ear, earFindings, hearing, method, methodNote, hear, nose, noseFindings, tonsil, throatFindings };
  const summary = thtSummary(state);
  const suggested = suggestAnjuran(state);
  const shownAnjuran = anjuranEdited ? anjuran : suggested || anjuran;

  function toggleEar(side: "kanan" | "kiri", code: string) {
    setEarFindings((current) => current.some((item) => item.code === code && item.side === side)
      ? current.filter((item) => !(item.code === code && item.side === side))
      : [...current, { code, side }]);
  }

  return (
    <form className="card" onSubmit={(event) => {
      event.preventDefault();
      const derived = deriveTht(state);
      if (derived.outcome == null) {
        setGaps(derived.empty);
        return;
      }
      const hearingRow = hearingPayload(state);
      if (!hearingRow) {
        setGaps(derived.empty.length ? derived.empty : ["Pendengaran"]);
        return;
      }
      setGaps([]);
      props.onSave([
        (version) => rpc("save_station_visit", {
          p_examination_id: props.exam.id,
          p_expected_version: version,
          p_mutation_id: newMutationId(),
          p_outcome: derived.outcome,
          p_recommendation: shownAnjuran || null,
          p_normal_explicit: derived.outcome === "normal",
          p_payload: {
            station: "tht",
            ...hearingRow,
            notes,
            findings: thtFindings(state).map((item) => ({ ...item, detail: null })),
            sections: {
              telinga_kanan: state.ear.kanan,
              telinga_kiri: state.ear.kiri,
              hidung: state.nose,
              pendengaran: state.hearing,
              tonsil_kanan: state.tonsil.kanan == null ? "" : String(state.tonsil.kanan),
              tonsil_kiri: state.tonsil.kiri == null ? "" : String(state.tonsil.kiri),
            },
          },
        }),
      ]);
    }}>
      <h3>THT</h3>
      <div className="two-col">
        {(["kanan", "kiri"] as const).map((side) => (
          <section key={side}>
            <h4>Telinga {side}</h4>
            <div className="tap-pair">
              <button type="button" className={ear[side] === "normal" ? "on-normal" : ""} disabled={props.readOnly} onClick={() => setEar((current) => ({ ...current, [side]: "normal" }))}>Normal</button>
              <button type="button" className={ear[side] === "abnormal" ? "on-abnormal" : ""} disabled={props.readOnly} onClick={() => setEar((current) => ({ ...current, [side]: "abnormal" }))}>Ada kelainan</button>
            </div>
            {ear[side] === "abnormal" && (
              <div className="chips">
                {EAR_CHIPS.map((item) => (
                  <button type="button" key={item.code} className={earFindings.some((finding) => finding.code === item.code && finding.side === side) ? "on" : ""} disabled={props.readOnly} onClick={() => toggleEar(side, item.code)}>{item.label}</button>
                ))}
              </div>
            )}
          </section>
        ))}
      </div>
      <h4>Pendengaran</h4>
      <div className="tap-pair">
        <button type="button" className={hearing === "ya" ? "on-normal" : ""} disabled={props.readOnly} onClick={() => setHearing("ya")}>Dilakukan</button>
        <button type="button" className={hearing === "tidak" ? "on-normal" : ""} disabled={props.readOnly} onClick={() => setHearing("tidak")}>Tidak dilakukan</button>
      </div>
      {hearing === "ya" && (
        <>
          <div className="chips">
            {(["tes bisik", "garpu tala", "lainnya"] as const).map((item) => (
              <button type="button" key={item} className={method === item ? "on" : ""} disabled={props.readOnly} onClick={() => setMethod(item)}>{item}</button>
            ))}
          </div>
          {method === "lainnya" && <label>Metode lain<input value={methodNote} disabled={props.readOnly} onChange={(event) => setMethodNote(event.target.value)} /></label>}
          <div className="two-col">
            {(["kanan", "kiri"] as const).map((side) => (
              <section key={side}>
                <h4>Hasil {side}</h4>
                <div className="tap-pair">
                  <button type="button" className={hear[side] === "normal" ? "on-normal" : ""} disabled={props.readOnly} onClick={() => setHear((current) => ({ ...current, [side]: "normal" }))}>Normal</button>
                  <button type="button" className={hear[side] === "curiga_gangguan" ? "on-abnormal" : ""} disabled={props.readOnly} onClick={() => setHear((current) => ({ ...current, [side]: "curiga_gangguan" }))}>Curiga gangguan</button>
                </div>
              </section>
            ))}
          </div>
        </>
      )}
      <h4>Hidung</h4>
      <div className="tap-pair">
        <button type="button" className={nose === "normal" ? "on-normal" : ""} disabled={props.readOnly} onClick={() => setNose("normal")}>Normal</button>
        <button type="button" className={nose === "abnormal" ? "on-abnormal" : ""} disabled={props.readOnly} onClick={() => setNose("abnormal")}>Ada kelainan</button>
      </div>
      {nose === "abnormal" && (
        <div className="chips">
          {NOSE_CHIPS.map((item) => (
            <button type="button" key={item.code} className={noseFindings.includes(item.code) ? "on" : ""} disabled={props.readOnly} onClick={() => setNoseFindings((current) => current.includes(item.code) ? current.filter((code) => code !== item.code) : [...current, item.code])}>{item.label}</button>
          ))}
        </div>
      )}
      <h4>Tenggorok</h4>
      <div className="two-col">
        <TonsilGrades sideLabel="Tonsil kanan" value={tonsil.kanan} disabled={props.readOnly} onChange={(grade) => setTonsil((current) => ({ ...current, kanan: grade }))} />
        <TonsilGrades sideLabel="Tonsil kiri" value={tonsil.kiri} disabled={props.readOnly} onChange={(grade) => setTonsil((current) => ({ ...current, kiri: grade }))} />
      </div>
      {(tonsilAbnormalSide(tonsil.kanan) || tonsilAbnormalSide(tonsil.kiri)) && (
        <div className="chips">
          <button type="button" className={throatFindings.includes("faringitis") ? "on" : ""} disabled={props.readOnly} onClick={() => setThroatFindings((current) => current.includes("faringitis") ? current.filter((code) => code !== "faringitis") : [...current, "faringitis"])}>Faringitis</button>
          <button type="button" className={throatFindings.includes("lainnya") ? "on" : ""} disabled={props.readOnly} onClick={() => setThroatFindings((current) => current.includes("lainnya") ? current.filter((code) => code !== "lainnya") : [...current, "lainnya"])}>Lainnya</button>
        </div>
      )}
      <label>Catatan<textarea value={notes} disabled={props.readOnly} onChange={(event) => setNotes(event.target.value)} /></label>
      {summary && <p>{summary}</p>}
      {gaps.length > 0 && <p role="alert">Masih kosong: {gaps.join(", ")}.</p>}
      <label>Anjuran<textarea value={shownAnjuran} disabled={props.readOnly} onChange={(event) => { setAnjuranEdited(true); setAnjuran(event.target.value); }} /></label>
      <button type="submit" disabled={props.readOnly}>Simpan</button>
    </form>
  );
}

function tonsilAbnormalSide(grade: TonsilGrade | null): boolean {
  return grade === 3 || grade === 4;
}

function EyeForm(props: {
  exam: ExamBundle;
  readOnly: boolean;
  onSave: (steps: Array<(version: number) => Promise<{ data: RpcResult | null; error: { message?: string; code?: string } | null }>>) => void;
}) {
  const [od, setOd] = useState(props.exam.eye?.visus_od ?? "");
  const [os, setOs] = useState(props.exam.eye?.visus_os ?? "");
  const [method, setMethod] = useState(props.exam.eye?.method ?? "Snellen");
  const [correction, setCorrection] = useState(props.exam.eye?.correction ?? "tanpa_koreksi");
  const [findings, setFindings] = useState(props.exam.eyeFindings.map((finding) => `${finding.code}|${finding.side}`));
  const savedMata = props.exam.eye?.section_choices?.mata;
  const [mataChoice, setMataChoice] = useState<Choice>(savedMata === "normal" || savedMata === "abnormal" ? savedMata : props.exam.eyeFindings.length > 0 ? "abnormal" : props.exam.status === "selesai" && props.exam.outcome === "normal" ? "normal" : "unset");
  const [mataGaps, setMataGaps] = useState<string[]>([]);
  const odOk = od === "" || isValidVisus(od);
  const osOk = os === "" || isValidVisus(os);
  return (
    <form className="card" onSubmit={(event) => {
      event.preventDefault();
      if (!odOk || !osOk) return;
      const derived = deriveSimple({
        sections: [
          { name: "Visus kanan", choice: od.trim() && odOk ? "normal" : "unset" },
          { name: "Visus kiri", choice: os.trim() && osOk ? "normal" : "unset" },
          { name: "Mata", choice: mataChoice === "abnormal" && findings.length === 0 ? "unset" : mataChoice },
        ],
        abnormal: findings.length > 0,
      });
      if (derived.outcome == null) {
        setMataGaps(derived.empty);
        return;
      }
      setMataGaps([]);
      props.onSave([
        (version) => rpc("save_station_visit", {
          p_examination_id: props.exam.id,
          p_expected_version: version,
          p_mutation_id: newMutationId(),
          p_outcome: derived.outcome,
          p_recommendation: derived.outcome === "kelainan" ? "Rujuk untuk pemeriksaan mata" : "Tidak perlu tindak lanjut",
          p_normal_explicit: derived.outcome === "normal",
          p_payload: {
            station: "mata",
            method,
            distance_m: 6,
            correction,
            visus_od: od || null,
            visus_os: os || null,
            notes: "Tidak ada program pembagian kacamata.",
            findings: findings.map((item) => {
              const [code, side] = item.split("|");
              return { code, side, detail: null };
            }),
            sections: { mata: mataChoice },
          },
        }),
      ]);
    }}>
      <h3>Mata</h3>
      <div className="two-col">
        <label>Visus kanan (OD)<input value={od} disabled={props.readOnly} onChange={(event) => setOd(event.target.value)} placeholder="6/6" /></label>
        <label>Visus kiri (OS)<input value={os} disabled={props.readOnly} onChange={(event) => setOs(event.target.value)} placeholder="6/6" /></label>
      </div>
      {!odOk && <p className="danger">Visus OD tidak dikenali.</p>}
      {!osOk && <p className="danger">Visus OS tidak dikenali.</p>}
      <label>Metode<input value={method} disabled={props.readOnly} onChange={(event) => setMethod(event.target.value)} /></label>
      <label>Koreksi
        <select value={correction} disabled={props.readOnly} onChange={(event) => setCorrection(event.target.value)}>
          <option value="tanpa_koreksi">Tanpa koreksi</option>
          <option value="dengan_koreksi">Dengan koreksi</option>
        </select>
      </label>
      <h4>Mata selain visus</h4>
      <div className="tap-pair">
        <button type="button" className={mataChoice === "normal" ? "on-normal" : ""} disabled={props.readOnly} onClick={() => { setMataChoice("normal"); setFindings([]); }}>Normal</button>
        <button type="button" className={mataChoice === "abnormal" ? "on-abnormal" : ""} disabled={props.readOnly} onClick={() => setMataChoice("abnormal")}>Ada kelainan</button>
      </div>
      {mataChoice === "abnormal" && (
        <div className="chips">
          {[
            ["penurunan_visus|OD", "Penurunan visus kanan"],
            ["penurunan_visus|OS", "Penurunan visus kiri"],
            ["dugaan_refraksi|bilateral", "Dugaan refraksi"],
            ["strabismus|bilateral", "Strabismus"],
          ].map(([item, label]) => (
            <button type="button" key={item} className={findings.includes(item) ? "on" : ""} disabled={props.readOnly} onClick={() => setFindings((current) => current.includes(item) ? current.filter((value) => value !== item) : [...current, item])}>{label}</button>
          ))}
        </div>
      )}
      {mataGaps.length > 0 && <p role="alert">Masih kosong: {mataGaps.join(", ")}.</p>}
      <p>{findings.length ? findings.map((item) => item.replace("|", " ")).join("; ") : mataChoice === "normal" ? "Mata: normal" : ""}</p>
      <button type="submit" disabled={props.readOnly || !odOk || !osOk}>Simpan</button>
    </form>
  );
}

function GigiStatus(props: {
  exam: ExamBundle;
  readOnly: boolean;
  onSave: (steps: Array<(version: number) => Promise<{ data: RpcResult | null; error: { message?: string; code?: string } | null }>>) => void;
}) {
  const blocking = props.exam.findings.filter((finding) => finding.code !== "kebersihan_mulut" || finding.hygiene !== "baik");
  const savedGigi = props.exam.meta?.section_choices?.gigi;
  const [choice, setChoice] = useState<Choice>(savedGigi === "normal" || savedGigi === "abnormal" ? savedGigi : blocking.length > 0 ? "abnormal" : props.exam.meta?.explicit_normal_recorded ? "normal" : "unset");
  const [gaps, setGaps] = useState<string[]>([]);
  const [anjuran, setAnjuran] = useState(props.exam.recommendation ?? "");
  const summary = blocking.map((finding) => FINDING_LABEL[finding.code] ?? finding.code).join(", ");
  return (
    <form className="card" onSubmit={(event) => {
      event.preventDefault();
      if (choice === "normal" && blocking.length > 0) {
        setGaps(["Masih ada temuan gigi"]);
        return;
      }
      const derived = deriveSimple({
        sections: [{ name: "Gigi dan mulut", choice: choice === "abnormal" && blocking.length === 0 ? "unset" : choice }],
        abnormal: blocking.length > 0,
      });
      if (derived.outcome == null) {
        setGaps(derived.empty);
        return;
      }
      setGaps([]);
      const chart = chartRows("permanen");
      const fdis = props.exam.teeth.length > 0 ? props.exam.teeth.map((tooth) => tooth.fdi) : [...chart.upper.flat(), ...chart.lower.flat()];
      const recommendation = derived.outcome === "kelainan" ? (anjuran || "Rujuk untuk perawatan gigi") : "Tidak perlu tindak lanjut";
      props.onSave([
        (version) => rpc("save_station_visit", {
          p_examination_id: props.exam.id,
          p_expected_version: version,
          p_mutation_id: newMutationId(),
          p_outcome: derived.outcome,
          p_recommendation: recommendation,
          p_normal_explicit: derived.outcome === "normal",
          p_payload: {
            station: "gigi",
            explicit_fdis: derived.outcome === "normal" ? fdis : null,
            sections: { gigi: derived.outcome },
          },
        }),
      ]);
    }}>
      <h3>Gigi dan mulut</h3>
      <div className="tap-pair">
        <button type="button" className={choice === "normal" ? "on-normal" : ""} disabled={props.readOnly} onClick={() => setChoice("normal")}>Tidak ada temuan gigi/mulut</button>
        <button type="button" className={choice === "abnormal" ? "on-abnormal" : ""} disabled={props.readOnly} onClick={() => setChoice("abnormal")}>Ada kelainan</button>
      </div>
      {summary && <p>{summary}</p>}
      {gaps.length > 0 && <p role="alert">Masih kosong: {gaps.join(", ")}.</p>}
      <label>Anjuran<textarea value={anjuran} disabled={props.readOnly} onChange={(event) => setAnjuran(event.target.value)} /></label>
      <button type="submit" disabled={props.readOnly}>Simpan</button>
    </form>
  );
}

function Workflow(props: {
  exam: ExamBundle;
  readOnly: boolean;
  canVerify: boolean;
  onSave: (result: Promise<{ data: RpcResult | null; error: { message?: string; code?: string } | null }>) => void;
}) {
  const [reason, setReason] = useState(props.exam.not_done_reason ?? "");
  return (
    <div className="card">
      <h3>Status pos</h3>
      <p>Status: <strong>{examStatusLabel(props.exam.status, props.exam.outcome)}</strong></p>
      {anjuranLabel(props.exam.recommendation, props.exam.anjuran_text) && <p>Anjuran tersimpan: {anjuranLabel(props.exam.recommendation, props.exam.anjuran_text)}</p>}
      <label>Alasan tidak dilakukan<textarea value={reason} disabled={props.readOnly} onChange={(event) => setReason(event.target.value)} /></label>
      <button type="button" disabled={props.readOnly || reason.trim().length < 3} onClick={() => props.onSave(rpc("set_exam_workflow", {
        p_examination_id: props.exam.id,
        p_expected_version: props.exam.version,
        p_mutation_id: newMutationId(),
        p_status: "tidak_dilakukan",
        p_outcome: "tidak_diperiksa",
        p_recommendation: null,
        p_not_done_reason: reason,
        p_normal_explicit: false,
      }))}>Tandai tidak dilakukan</button>
      {props.canVerify && (
        <button type="button" onClick={() => props.onSave(rpc("verify_examination", {
          p_examination_id: props.exam.id,
          p_expected_version: props.exam.version,
          p_mutation_id: newMutationId(),
        }))}>Sahkan hasil pos ini</button>
      )}
    </div>
  );
}
