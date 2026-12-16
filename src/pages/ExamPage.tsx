import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useOutletContext, useParams } from "react-router-dom";
import type { Membership } from "../App";
import { Odontogram } from "../components/Odontogram";
import { SaveNotice } from "../components/SaveNotice";
import { errorText, newMutationId, rpc, type RpcResult, type SaveState } from "../lib/api";
import { queueChecklistToggle, queueFindingDelete, type DentalOp, type FindingDraft } from "../lib/dentalQueue";
import { examFromPayload, type ExamPayload } from "../lib/examPayload";
import { examEntryTarget, loginPath, useClearOnSignOut, viewEpoch } from "../lib/sessionGate";
import { affectsDentalOutcome, type Hygiene } from "../lib/clinical/odontogram";
import { anthropometryView, STATUS_GIZI_HEADING } from "../lib/clinical/bmiForAge";
import { allChartFdis, chartRows } from "../lib/clinical/fdi";
import { restoredSection, textChoice } from "../lib/clinical/sectionChoice";
import {
  deriveSimple,
  deriveTht,
  CANAL_CHIPS,
  EAR_CHIPS,
  hearingPayload,
  NOSE_CHIPS,
  thtFindings,
  thtSummary,
  type Choice,
  type HearingChoice,
  type HearingEar,
  type ThtState,
  type TonsilGrade,
  tonsilGradeFromCode,
} from "../lib/clinical/tapExam";
import { AnjuranLine, GapAlert, RequiredMark } from "../components/RequiredMark";
import { TonsilGrades } from "../components/TonsilGrade";
import { TympanicPicker } from "../components/TympanicMembrane";
import { currentAnjuran, loadAnjuranTemplates, useAnjuran } from "../lib/anjuranTemplates";
import { anjuranLabel, examStatusLabel, FINDING_LABEL } from "../lib/report/labels";
import { verifyAction } from "../lib/verify";
import { cachedEvent, invalidateBootstrap, studentById } from "../lib/sessionCache";
import { CORRECTION_OPTIONS, EYE_METHODS, correctionLabel, eyeAutoFindings, eyeConclusion, initialStrabismus, isLowVisus, VISUS_LOW, VISUS_MAIN, visusLabel, type StrabismusChoice } from "../lib/clinical/eye";
import { isValidVisus, validateAnthropometry } from "../lib/clinical/validation";

type ExamBundle = ExamPayload;

interface OpenExam {
  ok?: boolean;
  student?: { full_name: string; participant_no: string; class_name: string; sex: string | null; birth_date: string | null; event_date: string | null };
  exam?: Record<string, unknown> | null;
}

function studentView(row: { fullName?: string; full_name?: string; participantNo?: string; participant_no?: string; className?: string; class_name?: string; sex: string | null; birthDate?: string | null; birth_date?: string | null }, eventDate: string | null) {
  return {
    full_name: row.full_name ?? row.fullName ?? "",
    participant_no: row.participant_no ?? row.participantNo ?? "",
    className: row.class_name ?? row.className ?? "",
    sex: row.sex,
    birthDate: row.birth_date ?? row.birthDate ?? null,
    eventDate,
  };
}

export function ExamPage() {
  const { membership } = useOutletContext<{ eventId: string; membership: Membership }>();
  const { eventId = "", participantId = "", station = "" } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const routeConfirmed = Boolean((location.state as { confirmed?: boolean } | null)?.confirmed);
  const [accepted, setAccepted] = useState(routeConfirmed);
  const [student, setStudent] = useState<{ full_name: string; participant_no: string; className: string; sex: string | null; birthDate: string | null; eventDate: string | null } | null>(null);
  const [exam, setExam] = useState<ExamBundle | null>(null);
  const [examLoaded, setExamLoaded] = useState(false);
  const [save, setSave] = useState<SaveState>("idle");
  const [detail, setDetail] = useState<string | undefined>();
  const currentStudent = useRef(participantId);
  currentStudent.current = participantId;
  const examRef = useRef<ExamBundle | null>(null);
  examRef.current = exam;
  const dentalQueue = useRef<DentalOp[]>([]);
  const dentalInflight = useRef<DentalOp | null>(null);
  const dentalVersion = useRef<number | null>(null);
  const dentalEpoch = useRef(0);
  const dentalTail = useRef(Promise.resolve());
  const dentalRunning = useRef(false);
  const findingsMirror = useRef<ExamBundle["findings"] | null>(null);
  const drainRef = useRef<() => Promise<void>>(async () => {});
  const wrongStation = examEntryTarget(membership.role, membership.stationCode, eventId, station);
  useEffect(() => { void loadAnjuranTemplates(); }, []);
  useClearOnSignOut(() => {
    setStudent(null);
    setExam(null);
    setExamLoaded(false);
    setSave("idle");
    setDetail(undefined);
    setAccepted(false);
  });

  const writable = membership.role === "petugas" && membership.stationCode === station;

  function showSavedExam(data: RpcResult | null): boolean {
    const payload = (data as { exam?: Record<string, unknown> | null } | null)?.exam;
    if (!payload) return false;
    adoptExam(examFromPayload(payload), dentalQueue.current.length === 0 && !dentalRunning.current);
    setExamLoaded(true);
    return true;
  }

  function adoptExam(next: ExamBundle | null, sync: boolean) {
    if (next && sync) {
      dentalVersion.current = next.version;
      findingsMirror.current = next.findings;
    }
    examRef.current = next;
    setExam(next);
  }

  async function load() {
    const seen = viewEpoch();
    const cachedStudent = studentById(eventId, participantId);
    if (cachedStudent) setStudent(studentView(cachedStudent, cachedEvent(eventId)?.eventDate ?? null));
    const result = await rpc<OpenExam>("open_station_exam", { p_participant_id: participantId, p_station: station });
    if (viewEpoch() !== seen) return;
    if (result.error || !result.data?.ok) {
      setDetail(errorText(result.error ?? { message: "Pemeriksaan tidak dapat dibuka." }));
      setSave("error");
      setExamLoaded(true);
      return;
    }
    if (result.data.student) setStudent(studentView(result.data.student, result.data.student.event_date));
    const next = result.data.exam ? examFromPayload(result.data.exam) : null;
    adoptExam(next, dentalQueue.current.length === 0);
    setExamLoaded(true);
  }

  useEffect(() => {
    setAccepted(routeConfirmed);
  }, [participantId, routeConfirmed]);

  useEffect(() => {
    dentalQueue.current = [];
    dentalInflight.current = null;
    dentalVersion.current = null;
    findingsMirror.current = null;
    if (wrongStation) return;
    const known = studentById(eventId, participantId);
    if (known) setStudent(studentView(known, cachedEvent(eventId)?.eventDate ?? null));
    setExamLoaded(false);
    void load();
  }, [participantId, station, wrongStation]);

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
    if (!showSavedExam(result.data)) await load();
    if (viewEpoch() !== seen || studentAtStart !== currentStudent.current) {
      setSave("stale");
      return;
    }
    setSave("saved");
    setDetail(undefined);
    invalidateBootstrap(eventId);
    returnToSearch();
  }

  function returnToSearch() {
    if (membership.role !== "petugas" || !membership.stationCode) return;
    navigate(`/kegiatan/${eventId}/cari`, { replace: true, state: { ready: true } });
  }

  async function persistChain(steps: Array<(version: number) => Promise<{ data: RpcResult | null; error: { message?: string; code?: string } | null }>>) {
    if (!examRef.current) return;
    await dentalTail.current;
    if (dentalRunning.current || dentalQueue.current.length > 0) await dentalTail.current;
    const studentAtStart = participantId;
    setSave("saving");
    let version = dentalVersion.current ?? examRef.current.version;
    let applied = false;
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
      if (typeof result.data.version === "number") {
        version = result.data.version;
        dentalVersion.current = version;
      }
      if (showSavedExam(result.data)) applied = true;
    }
    if (!applied) await load();
    if (studentAtStart !== currentStudent.current) {
      setSave("stale");
      return;
    }
    setSave("saved");
    setDetail(undefined);
    invalidateBootstrap(eventId);
    returnToSearch();
  }

  function findingBody(finding: FindingDraft) {
    return {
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
    };
  }

  async function runDentalOp(op: DentalOp): Promise<{ data: RpcResult | null; error: { message?: string; code?: string } | null }> {
    const current = examRef.current;
    if (!current) return { data: null, error: { message: "Pemeriksaan tidak dapat dibuka." } };
    let version = dentalVersion.current ?? current.version;
    if (op.kind === "delete" && op.serverId == null) {
      const opened = await rpc<OpenExam>("open_station_exam", { p_participant_id: participantId, p_station: station });
      if (opened.error || !opened.data?.exam) return { data: opened.data ?? null, error: opened.error ?? { message: "Pemeriksaan tidak dapat dibuka." } };
      const fresh = examFromPayload(opened.data.exam);
      version = fresh.version;
      dentalVersion.current = version;
      const match = fresh.findings.find((finding) => finding.code === op.code && (finding.fdi ?? null) === op.fdi && (finding.sextant ?? null) === op.sextant && (op.fillingHasCaries == null || finding.fillingHasCaries === op.fillingHasCaries));
      if (!match) return { data: { ok: true, version }, error: null };
      op.serverId = match.id;
    }
    if (op.kind === "add") {
      return rpc("save_dental_finding", {
        p_examination_id: current.id,
        p_expected_version: version,
        p_mutation_id: op.mutationId,
        p_finding: findingBody(op.finding),
      });
    }
    if (op.kind === "delete") {
      if (!op.serverId) return { data: { ok: true, version }, error: null };
      return rpc("delete_dental_finding", {
        p_finding_id: op.serverId,
        p_expected_version: version,
        p_mutation_id: op.mutationId,
      });
    }
    if (op.kind === "presence") {
      return rpc("save_tooth_status", {
        p_examination_id: current.id,
        p_expected_version: version,
        p_mutation_id: op.mutationId,
        p_fdi: op.fdi,
        p_presence: op.presence,
      });
    }
    if (op.kind === "hygiene") {
      return rpc("set_oral_hygiene", {
        p_examination_id: current.id,
        p_expected_version: version,
        p_mutation_id: op.mutationId,
        p_hygiene: op.hygiene,
      });
    }
    if (op.kind === "protocol") {
      return rpc("set_protocol_complete", {
        p_examination_id: current.id,
        p_expected_version: version,
        p_mutation_id: op.mutationId,
        p_complete: op.complete,
      });
    }
    return rpc("record_explicit_normal", {
      p_examination_id: current.id,
      p_expected_version: version,
      p_mutation_id: op.mutationId,
      p_fdis: op.fdis,
    });
  }

  async function drainDental() {
    const studentAtStart = currentStudent.current;
    setSave("saving");
    let failed = false;
    while (dentalQueue.current.length > 0) {
      const op = dentalQueue.current[0];
      dentalInflight.current = op;
      const result = await runDentalOp(op);
      dentalInflight.current = null;
      if (studentAtStart !== currentStudent.current) {
        dentalQueue.current = [];
        setSave("stale");
        failed = true;
        break;
      }
      if (result.error || result.data?.ok !== true) {
        failed = true;
        dentalQueue.current = [];
        setSave("error");
        setDetail(errorText(result.error ?? { message: "Server tidak mengonfirmasi simpanan." }));
        await load();
        break;
      }
      if (typeof result.data.version === "number") dentalVersion.current = result.data.version;
      dentalQueue.current.shift();
    }
    if (!failed && studentAtStart === currentStudent.current && dentalQueue.current.length === 0) {
      const stamp = dentalEpoch.current;
      const result = await rpc<OpenExam>("open_station_exam", { p_participant_id: participantId, p_station: station });
      if (stamp === dentalEpoch.current && dentalQueue.current.length === 0 && studentAtStart === currentStudent.current) {
        if (result.error || !result.data?.exam) {
          setSave("error");
          setDetail(errorText(result.error ?? { message: "Pemeriksaan tidak dapat dibuka." }));
        } else {
          adoptExam(examFromPayload(result.data.exam), true);
          setSave("saved");
          setDetail(undefined);
        }
      }
    }
  }

  drainRef.current = drainDental;

  function kickDental() {
    if (dentalRunning.current) return;
    dentalRunning.current = true;
    const job = drainRef.current().finally(() => {
      dentalRunning.current = false;
      if (dentalQueue.current.length > 0) kickDental();
    });
    dentalTail.current = job.then(() => undefined, () => undefined);
  }

  function remember(next: ExamBundle) {
    examRef.current = next;
    findingsMirror.current = next.findings;
    setExam(next);
  }

  function enqueueChecklist(draft: FindingDraft) {
    const current = examRef.current;
    if (!current) return;
    dentalEpoch.current += 1;
    const next = queueChecklistToggle(findingsMirror.current ?? current.findings, dentalQueue.current, dentalInflight.current, draft, {
      localId: `local:${newMutationId()}`,
      mutationId: newMutationId(),
    });
    dentalQueue.current = next.queue;
    remember({ ...current, findings: next.findings });
    kickDental();
  }

  function enqueueDental(op: DentalOp, next: ExamBundle) {
    dentalEpoch.current += 1;
    dentalQueue.current = [...dentalQueue.current, op];
    remember(next);
    kickDental();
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
      {station === "umum" && <GeneralForm key={`${exam.id}-${exam.version}`} exam={exam} readOnly={readOnly} warnings={measure.warnings} sex={student?.sex ?? null} birthDate={student?.birthDate ?? null} eventDate={student?.eventDate ?? null} onSave={(steps) => void persistChain(steps)} />}
      {station === "gigi" && (
        <Odontogram
          teeth={exam.teeth}
          findings={exam.findings}
          disabled={readOnly}
          explicitNormal={Boolean(exam.meta?.explicit_normal_recorded)}
          protocolComplete={Boolean(exam.meta?.protocol_complete)}
          onAdd={(finding) => enqueueChecklist(finding)}
          onDelete={(id) => {
            const current = examRef.current;
            if (!current) return;
            dentalEpoch.current += 1;
            const next = queueFindingDelete(findingsMirror.current ?? current.findings, dentalQueue.current, dentalInflight.current, id, newMutationId());
            dentalQueue.current = next.queue;
            remember({ ...current, findings: next.findings });
            kickDental();
          }}
          onPresence={(fdi, presence) => {
            const current = examRef.current;
            if (!current) return;
            const teeth = current.teeth.some((tooth) => tooth.fdi === fdi)
              ? current.teeth.map((tooth) => tooth.fdi === fdi ? { ...tooth, presence } : tooth)
              : [...current.teeth, { fdi, presence }];
            enqueueDental({ kind: "presence", mutationId: newMutationId(), fdi, presence }, { ...current, teeth });
          }}
          onHygiene={(hygiene: Hygiene) => {
            const current = examRef.current;
            if (!current) return;
            const findings = [
              ...current.findings.filter((finding) => finding.code !== "kebersihan_mulut"),
              { id: `local:${newMutationId()}`, code: "kebersihan_mulut" as const, location: "menyeluruh" as const, hygiene },
            ];
            enqueueDental({ kind: "hygiene", mutationId: newMutationId(), hygiene }, { ...current, findings });
          }}
          onProtocol={(complete) => {
            const current = examRef.current;
            if (!current) return;
            const meta = current.meta ?? { explicit_normal_recorded: false, protocol_complete: false, index_status: "tidak_tersedia", dmft_total: null, perm_total: null, index_note: null, section_choices: null };
            enqueueDental({ kind: "protocol", mutationId: newMutationId(), complete }, { ...current, meta: { ...meta, protocol_complete: complete } });
          }}
          onFinish={() => {
            const current = examRef.current;
            if (!current) return;
            const fdis = allChartFdis();
            const blocking = current.findings.some((finding) => finding.code !== "kebersihan_mulut");
            const outcome = blocking ? "kelainan" : "normal";
            void persistChain([
              (version) => rpc("record_explicit_normal", {
                p_examination_id: current.id,
                p_expected_version: version,
                p_mutation_id: newMutationId(),
                p_fdis: fdis,
              }),
              (version) => rpc("set_protocol_complete", {
                p_examination_id: current.id,
                p_expected_version: version,
                p_mutation_id: newMutationId(),
                p_complete: true,
              }),
              (version) => rpc("save_station_visit", {
                p_examination_id: current.id,
                p_expected_version: version,
                p_mutation_id: newMutationId(),
                p_outcome: outcome,
                p_recommendation: currentAnjuran("gigi", outcome),
                p_normal_explicit: outcome === "normal",
                p_payload: {
                  station: "gigi",
                  explicit_fdis: outcome === "normal" ? fdis : null,
                  sections: { gigi: outcome },
                },
              }),
            ]);
          }}
          onExplicit={(fdis) => {
            const current = examRef.current;
            if (!current) return;
            const known = new Set(current.teeth.map((tooth) => tooth.fdi));
            const teeth = [
              ...current.teeth.map((tooth) => fdis.includes(tooth.fdi) && !tooth.presence ? { ...tooth, presence: "ada" } : tooth),
              ...fdis.filter((fdi) => !known.has(fdi)).map((fdi) => ({ fdi, presence: "ada" })),
            ];
            const meta = current.meta ?? { explicit_normal_recorded: false, protocol_complete: false, index_status: "tidak_tersedia", dmft_total: null, perm_total: null, index_note: null, section_choices: null };
            enqueueDental({ kind: "explicit", mutationId: newMutationId(), fdis }, { ...current, teeth, meta: { ...meta, explicit_normal_recorded: true } });
          }}
        />
      )}
      {station === "gigi" && (
        <GigiStatus
          key={`${exam.id}-${exam.version}`}
          exam={exam}
          readOnly={readOnly}
          onSave={(steps) => void persistChain(steps)}
        />
      )}
      {station === "tht" && <EntForm key={`${exam.id}-${exam.version}`} exam={exam} readOnly={readOnly} onSave={(steps) => void persistChain(steps)} />}
      {station === "mata" && <EyeForm key={`${exam.id}-${exam.version}`} exam={exam} readOnly={readOnly} onSave={(steps) => void persistChain(steps)} />}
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
  const savedSections = props.exam.general?.section_choices ?? {};
  const [complaint, setComplaint] = useState(props.exam.general?.complaint ?? "");
  const [keluhanChoice, setKeluhanChoice] = useState<Choice>(restoredSection(savedSections.keluhan, textChoice(props.exam.general?.complaint, "Tidak ada keluhan")));
  const [physical, setPhysical] = useState(props.exam.general?.physical_findings ?? "");
  const [fisikChoice, setFisikChoice] = useState<Choice>(restoredSection(savedSections.fisik, textChoice(props.exam.general?.physical_findings, "Tidak ada kelainan")));
  const [umumGaps, setUmumGaps] = useState<string[]>([]);
  const [other, setOther] = useState(props.exam.general?.other_findings ?? "");
  const check = validateAnthropometry(weight === "" ? null : Number(weight), height === "" ? null : Number(height));
  const umumOutcome = keluhanChoice === "unset" || fisikChoice === "unset" ? null : keluhanChoice === "abnormal" || fisikChoice === "abnormal" ? "kelainan" as const : "normal" as const;
  const umumAnjuran = useAnjuran("umum", umumOutcome);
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
          p_recommendation: umumAnjuran || currentAnjuran("umum", derived.outcome as "normal" | "kelainan"),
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
      <RequiredMark label="Berat (kg)" answered={weight.trim() !== ""}>
        <input inputMode="decimal" aria-label="Berat (kg)" value={weight} disabled={props.readOnly} onChange={(event) => setWeight(event.target.value)} />
      </RequiredMark>
      <RequiredMark label="Tinggi (cm)" answered={height.trim() !== ""}>
        <input inputMode="decimal" aria-label="Tinggi (cm)" value={height} disabled={props.readOnly} onChange={(event) => setHeight(event.target.value)} />
      </RequiredMark>
      <label>IMT/BMI (kg/m²)<input readOnly aria-label="IMT" value={view.bmiText} /></label>
      <label>z IMT/U<input readOnly aria-label="z IMT/U" value={view.zText} /></label>
      <p><strong>{STATUS_GIZI_HEADING}</strong><br />{view.statusText}</p>
      {check.errors.map((item) => <p key={item} className="danger">{item}</p>)}
      {props.warnings.map((item) => <p key={item} className="warn">{item}</p>)}
      <RequiredMark label="Keluhan" answered={keluhanChoice !== "unset" && (keluhanChoice !== "abnormal" || complaint.trim() !== "")}>
      <div className="tap-pair">
        <button type="button" aria-pressed={keluhanChoice === "normal"} className={keluhanChoice === "normal" ? "on-normal" : ""} disabled={props.readOnly} onClick={() => { setKeluhanChoice("normal"); setComplaint((current) => current.trim() ? current : "Tidak ada keluhan"); }}>Normal</button>
        <button type="button" aria-pressed={keluhanChoice === "abnormal"} className={keluhanChoice === "abnormal" ? "on-abnormal" : ""} disabled={props.readOnly} onClick={() => { setKeluhanChoice("abnormal"); setComplaint((current) => current === "Tidak ada keluhan" ? "" : current); }}>Ada kelainan</button>
      </div>
      </RequiredMark>
      {(keluhanChoice === "abnormal" || (complaint.trim() !== "" && complaint.trim() !== "Tidak ada keluhan")) && <label>Keluhan<textarea value={complaint} disabled={props.readOnly} onChange={(event) => setComplaint(event.target.value)} /></label>}
      <RequiredMark label="Pemeriksaan fisik" answered={fisikChoice !== "unset" && (fisikChoice !== "abnormal" || physical.trim() !== "")}>
      <div className="tap-pair">
        <button type="button" aria-pressed={fisikChoice === "normal"} className={fisikChoice === "normal" ? "on-normal" : ""} disabled={props.readOnly} onClick={() => { setFisikChoice("normal"); setPhysical((current) => current.trim() ? current : "Tidak ada kelainan"); }}>Normal</button>
        <button type="button" aria-pressed={fisikChoice === "abnormal"} className={fisikChoice === "abnormal" ? "on-abnormal" : ""} disabled={props.readOnly} onClick={() => { setFisikChoice("abnormal"); setPhysical((current) => current === "Tidak ada kelainan" ? "" : current); }}>Ada kelainan</button>
      </div>
      </RequiredMark>
      {(fisikChoice === "abnormal" || (physical.trim() !== "" && physical.trim() !== "Tidak ada kelainan")) && <label>Pemeriksaan fisik<textarea value={physical} disabled={props.readOnly} onChange={(event) => setPhysical(event.target.value)} /></label>}
      <label>Catatan<textarea value={other} disabled={props.readOnly} onChange={(event) => setOther(event.target.value)} /></label>
      <AnjuranLine text={umumAnjuran} />
      <GapAlert gaps={umumGaps} />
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
  const [gaps, setGaps] = useState<string[]>([]);
  const state: ThtState = { ear, earFindings, hearing, method, methodNote, hear, nose, noseFindings, tonsil, throatFindings };
  const summary = thtSummary(state);
  const thtOutcome = deriveTht(state).outcome;
  const thtAnjuran = useAnjuran("tht", thtOutcome);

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
          p_recommendation: thtAnjuran || currentAnjuran("tht", derived.outcome as "normal" | "kelainan"),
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
          <section key={side} className={ear[side] === "unset" ? "need" : ""}>
            <h4>Telinga {side}</h4>
            {ear[side] === "unset" && <span className="wajib">Wajib</span>}
            <div className="tap-pair">
              <button type="button" aria-pressed={ear[side] === "normal"} className={ear[side] === "normal" ? "on-normal" : ""} disabled={props.readOnly} onClick={() => setEar((current) => ({ ...current, [side]: "normal" }))}>Normal</button>
              <button type="button" aria-pressed={ear[side] === "abnormal"} className={ear[side] === "abnormal" ? "on-abnormal" : ""} disabled={props.readOnly} onClick={() => setEar((current) => ({ ...current, [side]: "abnormal" }))}>Ada kelainan</button>
            </div>
            <TympanicPicker
              sideLabel={`Membran timpani ${side}`}
              normal={ear[side] === "normal"}
              selected={earFindings.filter((finding) => finding.side === side).map((finding) => finding.code)}
              disabled={props.readOnly}
              onNormal={() => setEar((current) => ({ ...current, [side]: "normal" }))}
              onToggle={(code) => {
                setEar((current) => ({ ...current, [side]: "abnormal" }));
                toggleEar(side, code);
              }}
            />
            {ear[side] === "abnormal" && (
              <div className="chips">
                {CANAL_CHIPS.map((item) => (
                  <button type="button" key={item.code} className={earFindings.some((finding) => finding.code === item.code && finding.side === side) ? "on" : ""} disabled={props.readOnly} onClick={() => toggleEar(side, item.code)}>{item.label}</button>
                ))}
              </div>
            )}
          </section>
        ))}
      </div>
      <div className={hearing === "unset" || (hearing === "ya" && !method) ? "need" : ""}>
      <h4>Pendengaran</h4>
      {hearing === "unset" && <span className="wajib">Wajib</span>}
      <div className="tap-pair">
        <button type="button" aria-pressed={hearing === "ya"} className={hearing === "ya" ? "on-normal" : ""} disabled={props.readOnly} onClick={() => setHearing("ya")}>Dilakukan</button>
        <button type="button" aria-pressed={hearing === "tidak"} className={hearing === "tidak" ? "on-normal" : ""} disabled={props.readOnly} onClick={() => setHearing("tidak")}>Tidak dilakukan</button>
      </div>
      {hearing === "ya" && (
        <>
          <div className="chips">
            {(["tes bisik", "garpu tala", "lainnya"] as const).map((item) => (
              <button type="button" key={item} aria-pressed={method === item} className={method === item ? "on" : ""} disabled={props.readOnly} onClick={() => setMethod(item)}>{item}</button>
            ))}
            {!method && <span className="wajib">Wajib</span>}
          </div>
          {method === "lainnya" && <label>Metode lain<input value={methodNote} disabled={props.readOnly} onChange={(event) => setMethodNote(event.target.value)} /></label>}
          <div className="two-col">
            {(["kanan", "kiri"] as const).map((side) => (
              <section key={side}>
                <h4>Hasil {side}</h4>
                <div className={hear[side] === "unset" ? "need" : ""}>
                <div className="tap-pair">
                  <button type="button" aria-pressed={hear[side] === "normal"} className={hear[side] === "normal" ? "on-normal" : ""} disabled={props.readOnly} onClick={() => setHear((current) => ({ ...current, [side]: "normal" }))}>Normal</button>
                  <button type="button" aria-pressed={hear[side] === "curiga_gangguan"} className={hear[side] === "curiga_gangguan" ? "on-abnormal" : ""} disabled={props.readOnly} onClick={() => setHear((current) => ({ ...current, [side]: "curiga_gangguan" }))}>Curiga gangguan</button>
                </div>
                {hear[side] === "unset" && <span className="wajib">Wajib</span>}
                </div>
              </section>
            ))}
          </div>
        </>
      )}
      </div>
      <div className={nose === "unset" ? "need" : ""}>
      <h4>Hidung</h4>
      {nose === "unset" && <span className="wajib">Wajib</span>}
      <div className="tap-pair">
        <button type="button" aria-pressed={nose === "normal"} className={nose === "normal" ? "on-normal" : ""} disabled={props.readOnly} onClick={() => setNose("normal")}>Normal</button>
        <button type="button" aria-pressed={nose === "abnormal"} className={nose === "abnormal" ? "on-abnormal" : ""} disabled={props.readOnly} onClick={() => setNose("abnormal")}>Ada kelainan</button>
      </div>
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
        <div className={tonsil.kanan == null ? "need" : ""}>
          {tonsil.kanan == null && <span className="wajib">Wajib</span>}
          <TonsilGrades sideLabel="Tonsil kanan" value={tonsil.kanan} disabled={props.readOnly} onChange={(grade) => setTonsil((current) => ({ ...current, kanan: grade }))} />
        </div>
        <div className={tonsil.kiri == null ? "need" : ""}>
          {tonsil.kiri == null && <span className="wajib">Wajib</span>}
          <TonsilGrades sideLabel="Tonsil kiri" value={tonsil.kiri} disabled={props.readOnly} onChange={(grade) => setTonsil((current) => ({ ...current, kiri: grade }))} />
        </div>
      </div>
      {(tonsilAbnormalSide(tonsil.kanan) || tonsilAbnormalSide(tonsil.kiri)) && (
        <div className="chips">
          <button type="button" aria-pressed={throatFindings.includes("faringitis")} className={throatFindings.includes("faringitis") ? "on" : ""} disabled={props.readOnly} onClick={() => setThroatFindings((current) => current.includes("faringitis") ? current.filter((code) => code !== "faringitis") : [...current, "faringitis"])}>Faringitis</button>
          <button type="button" aria-pressed={throatFindings.includes("lainnya")} className={throatFindings.includes("lainnya") ? "on" : ""} disabled={props.readOnly} onClick={() => setThroatFindings((current) => current.includes("lainnya") ? current.filter((code) => code !== "lainnya") : [...current, "lainnya"])}>Lainnya</button>
        </div>
      )}
      <label>Catatan<textarea value={notes} disabled={props.readOnly} onChange={(event) => setNotes(event.target.value)} /></label>
      {summary && <p>{summary}</p>}
      <AnjuranLine text={thtAnjuran} />
      <GapAlert gaps={gaps} />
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
  const [correction, setCorrection] = useState(props.exam.eye?.correction ?? "");
  const [strabismus, setStrabismus] = useState<StrabismusChoice>(initialStrabismus(props.exam.status, props.exam.eyeFindings));
  const [mataGaps, setMataGaps] = useState<string[]>([]);
  const odOk = od === "" || isValidVisus(od);
  const osOk = os === "" || isValidVisus(os);
  const findings = eyeAutoFindings(od, os, strabismus);
  const conclusion = eyeConclusion(od, os, strabismus);
  const mataOutcome = !od.trim() || !os.trim() ? null : findings.length > 0 ? "kelainan" as const : strabismus === "tidak" ? "normal" as const : null;
  const mataAnjuran = useAnjuran("mata", mataOutcome);
  return (
    <form className="card" onSubmit={(event) => {
      event.preventDefault();
      if (!odOk || !osOk) return;
      const derived = deriveSimple({
        sections: [
          { name: "Visus kanan", choice: od.trim() && odOk ? "normal" : "unset" },
          { name: "Visus kiri", choice: os.trim() && osOk ? "normal" : "unset" },
          { name: "Koreksi", choice: correction ? "normal" : "unset" },
          { name: "Strabismus", choice: strabismus === "unset" ? "unset" : "normal" },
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
          p_recommendation: mataAnjuran || currentAnjuran("mata", derived.outcome as "normal" | "kelainan"),
          p_normal_explicit: derived.outcome === "normal",
          p_payload: {
            station: "mata",
            method,
            distance_m: 6,
            correction,
            visus_od: od || null,
            visus_os: os || null,
            notes: "Tidak ada program pembagian kacamata pada kegiatan ini.",
            findings: findings.map((item) => ({ code: item.code, side: item.side, detail: null })),
            sections: { mata: derived.outcome === "kelainan" ? "abnormal" : "normal" },
          },
        }),
      ]);
    }}>
      <h3>Mata</h3>
      <div className="two-col">
        <div className={od.trim() ? "" : "need"}>
          {!od.trim() && <span className="wajib">Wajib</span>}
          <VisusPicker label="Visus kanan" value={od} disabled={props.readOnly} onChange={setOd} />
        </div>
        <div className={os.trim() ? "" : "need"}>
          {!os.trim() && <span className="wajib">Wajib</span>}
          <VisusPicker label="Visus kiri" value={os} disabled={props.readOnly} onChange={setOs} />
        </div>
      </div>
      {!odOk && <p className="danger">Visus kanan tidak dikenali.</p>}
      {!osOk && <p className="danger">Visus kiri tidak dikenali.</p>}
      <fieldset className={method.trim() ? "membrane-col" : "membrane-col need"}>
        <legend>Metode {!method.trim() && <span className="wajib">Wajib</span>}</legend>
        <div className="chips">
          {EYE_METHODS.map((item) => (
            <button type="button" key={item} className={method === item ? "on" : ""} disabled={props.readOnly} aria-pressed={method === item} onClick={() => setMethod(item)}>{item}</button>
          ))}
          {method && !(EYE_METHODS as readonly string[]).includes(method) && (
            <button type="button" className="on" disabled={props.readOnly} aria-pressed>{method}</button>
          )}
        </div>
      </fieldset>
      <fieldset className={correction ? "membrane-col" : "membrane-col need"}>
        <legend>Koreksi {!correction && <span className="wajib">Wajib</span>}</legend>
        <div className="chips">
          {CORRECTION_OPTIONS.map((item) => (
            <button type="button" key={item.value} className={correction === item.value ? "on" : ""} disabled={props.readOnly} aria-pressed={correction === item.value} onClick={() => setCorrection(item.value)}>{item.label}</button>
          ))}
          {correction === "dengan_koreksi" && (
            <button type="button" className="on" disabled={props.readOnly} aria-pressed>Dengan koreksi</button>
          )}
        </div>
      </fieldset>
      <fieldset className={strabismus === "unset" ? "membrane-col need" : "membrane-col"}>
        <legend>Strabismus {strabismus === "unset" && <span className="wajib">Wajib</span>}</legend>
        <div className="tap-pair">
          <button type="button" className={strabismus === "tidak" ? "on-normal" : ""} disabled={props.readOnly} aria-pressed={strabismus === "tidak"} onClick={() => setStrabismus("tidak")}>Tidak ada</button>
          <button type="button" className={strabismus === "ada" ? "on-abnormal" : ""} disabled={props.readOnly} aria-pressed={strabismus === "ada"} onClick={() => setStrabismus("ada")}>Ada</button>
        </div>
      </fieldset>
      <h4>Kesimpulan</h4>
      {correction && <p>Koreksi: {correctionLabel(correction)}</p>}
      {conclusion && <p>{conclusion}</p>}
      <AnjuranLine text={mataAnjuran} />
      <GapAlert gaps={mataGaps} />
      <button type="submit" disabled={props.readOnly || !odOk || !osOk}>Simpan</button>
    </form>
  );
}

function VisusPicker(props: { label: string; value: string; disabled: boolean; onChange: (value: string) => void }) {
  const [openLow, setOpenLow] = useState(false);
  const knownMain = (VISUS_MAIN as readonly string[]).includes(props.value);
  const knownLow = isLowVisus(props.value);
  const showLow = openLow || knownLow;
  return (
    <fieldset className="membrane-col">
      <legend>{props.label}</legend>
      <div className="chips">
        {VISUS_MAIN.map((item) => (
          <button type="button" key={item} className={props.value === item ? "on" : ""} disabled={props.disabled} aria-pressed={props.value === item} onClick={() => { setOpenLow(false); props.onChange(item); }}>{item}</button>
        ))}
        <button type="button" className={showLow ? "on" : ""} disabled={props.disabled} aria-pressed={showLow} onClick={() => setOpenLow(true)}>{"<6/60"}</button>
        {props.value && !knownMain && !knownLow && (
          <button type="button" className="on" disabled={props.disabled} aria-pressed>{visusLabel(props.value)}</button>
        )}
      </div>
      {showLow && (
        <div className="chips">
          {VISUS_LOW.map((item) => (
            <button type="button" key={item.value} className={props.value === item.value ? "on" : ""} disabled={props.disabled} aria-pressed={props.value === item.value} onClick={() => props.onChange(item.value)}>{item.label}</button>
          ))}
        </div>
      )}
    </fieldset>
  );
}

function GigiStatus(props: {
  exam: ExamBundle;
  readOnly: boolean;
  onSave: (steps: Array<(version: number) => Promise<{ data: RpcResult | null; error: { message?: string; code?: string } | null }>>) => void;
}) {
  const blocking = props.exam.findings.filter((finding) => affectsDentalOutcome(finding));
  const savedGigi = props.exam.meta?.section_choices?.gigi;
  const [choice, setChoice] = useState<Choice>(restoredSection(savedGigi, blocking.length > 0 ? "abnormal" : props.exam.meta?.explicit_normal_recorded ? "normal" : "unset"));
  const [gaps, setGaps] = useState<string[]>([]);
  const gigiOutcome = choice === "unset" || (choice === "abnormal" && blocking.length === 0) ? null : choice === "abnormal" || blocking.length > 0 ? "kelainan" as const : "normal" as const;
  const gigiAnjuran = useAnjuran("gigi", gigiOutcome);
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
      const recommendation = gigiAnjuran || currentAnjuran("gigi", derived.outcome as "normal" | "kelainan");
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
      <RequiredMark label="Hasil gigi" answered={choice !== "unset"}>
      <div className="tap-pair">
        <button type="button" aria-pressed={choice === "normal"} className={choice === "normal" ? "on-normal" : ""} disabled={props.readOnly} onClick={() => setChoice("normal")}>Tidak ada temuan gigi/mulut</button>
        <button type="button" aria-pressed={choice === "abnormal"} className={choice === "abnormal" ? "on-abnormal" : ""} disabled={props.readOnly} onClick={() => setChoice("abnormal")}>Ada kelainan</button>
      </div>
      </RequiredMark>
      {summary && <p>{summary}</p>}
      <AnjuranLine text={gigiAnjuran} />
      <GapAlert gaps={gaps} />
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
      {props.canVerify && (() => {
        const action = verifyAction(props.exam);
        return (
          <>
            {action.reason && <p>{action.reason}.</p>}
            <button type="button" disabled={!action.enabled} onClick={() => props.onSave(rpc("verify_examination", {
              p_examination_id: props.exam.id,
              p_expected_version: props.exam.version,
              p_mutation_id: newMutationId(),
            }))}>Sahkan hasil pos ini</button>
          </>
        );
      })()}
    </div>
  );
}
