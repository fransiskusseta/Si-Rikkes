import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useOutletContext, useParams } from "react-router-dom";
import type { Membership } from "../App";
import { Odontogram } from "../components/Odontogram";
import { SaveNotice } from "../components/SaveNotice";
import { authToken, errorText, newMutationId, rpc, type RpcResult, type SaveState } from "../lib/api";
import { examEntryTarget, installedGate, isSessionFailure, loginPath, useClearOnSignOut, viewEpoch, whenAccessToken } from "../lib/sessionGate";
import type { DentalFinding, Hygiene } from "../lib/clinical/odontogram";
import { anthropometryView, KELAINAN_OPTION_LABEL, NORMAL_OPTION_LABEL, STATUS_GIZI_HEADING } from "../lib/clinical/bmiForAge";
import { isValidVisus, validateAnthropometry } from "../lib/clinical/validation";
import { supabase } from "../lib/supabase";

interface ExamBundle {
  id: string;
  version: number;
  status: string;
  outcome: string;
  recommendation: string | null;
  normal_explicit: boolean;
  verified_at: string | null;
  not_done_reason: string | null;
  general: { weight_kg: number | null; height_cm: number | null; bmi: number | null; bmi_z: number | null; nutrition_label: string | null; nutrition_reason: string | null; complaint: string | null; physical_findings: string | null; other_findings: string | null } | null;
  teeth: { fdi: number; presence: string }[];
  findings: DentalFinding[];
  meta: { explicit_normal_recorded: boolean; protocol_complete: boolean; index_status: string; dmft_total: number | null; perm_total: number | null; index_note: string | null } | null;
  ent: { hearing_performed: boolean; hearing_method: string | null; hearing_right: string | null; hearing_left: string | null; hearing_impression: string; notes: string | null } | null;
  entFindings: { id: string; code: string; side: string; detail: string | null }[];
  eye: { method: string | null; distance_m: number | null; correction: string | null; visus_od: string | null; visus_os: string | null; notes: string | null } | null;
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
    const seen = viewEpoch();
    const person = await supabase!.from("participants").select("full_name, participant_no, sex, birth_date, event_classes(name), events(event_date)").eq("id", participantId).setHeader("Authorization", `Bearer ${token}`).maybeSingle();
    if (viewEpoch() !== seen) return;
    if (person.error && isSessionFailure(person.error)) {
      setDetail(errorText(person.error));
      setSave("error");
      setExamLoaded(true);
      return;
    }
    if (person.data) setStudent(readStudent(person.data as StudentRow));
    if (writable) {
      const ensured = await rpc("ensure_examination", { p_participant_id: participantId, p_station_code: station });
      if (viewEpoch() !== seen) return;
      if (ensured.error || !ensured.data?.ok) {
        setDetail(errorText(ensured.error));
        setSave("error");
        setExamLoaded(true);
        return;
      }
    }
    const { data, error } = await supabase!
      .from("examinations")
      .select(`id, version, status, outcome, recommendation, normal_explicit, verified_at, not_done_reason,
        event_stations(code),
        general_results(weight_kg, height_cm, bmi, bmi_z, nutrition_label, nutrition_reason, complaint, physical_findings, other_findings),
        dental_tooth_status(fdi, presence),
        dental_findings(id, finding_code, location_type, fdi, sextant, anatomical_site, filling_has_caries, hygiene, malocclusion, lesion, detail),
        dental_exam_meta(explicit_normal_recorded, protocol_complete, index_status, dmft_total, perm_total, index_note),
        ent_results(hearing_performed, hearing_method, hearing_right, hearing_left, hearing_impression, notes),
        ent_findings(id, code, side, detail),
        eye_results(method, distance_m, correction, visus_od, visus_os, notes),
        eye_findings(id, code, side, detail)`)
      .eq("participant_id", participantId)
      .setHeader("Authorization", `Bearer ${token}`);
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
  }

  useEffect(() => {
    setAccepted(routeConfirmed);
  }, [participantId, routeConfirmed]);

  useEffect(() => {
    if (wrongStation) return;
    let cancel = false;
    void (async () => {
      const seen = viewEpoch();
      const token = await authToken();
      if (cancel || viewEpoch() !== seen || !token || !supabase) return;
      const person = await supabase.from("participants").select("full_name, participant_no, sex, birth_date, event_classes(name), events(event_date)").eq("id", participantId).setHeader("Authorization", `Bearer ${token}`).maybeSingle();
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
        <p>Pos {station}. Status: <strong>{exam.status}</strong>. {exam.verified_at ? "Sudah disahkan." : "Belum disahkan."} Versi {exam.version}.</p>
        <SaveNotice state={save} detail={detail} />
      </div>
      {station === "umum" && <GeneralForm exam={exam} readOnly={readOnly} warnings={measure.warnings} sex={student?.sex ?? null} birthDate={student?.birthDate ?? null} eventDate={student?.eventDate ?? null} onSave={(payload) => commit(participantId, payload)} />}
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
      {station === "tht" && <EntForm exam={exam} readOnly={readOnly} onSave={(payload) => commit(participantId, payload)} />}
      {station === "mata" && <EyeForm exam={exam} readOnly={readOnly} onSave={(payload) => commit(participantId, payload)} />}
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
  onSave: (result: Promise<{ data: RpcResult | null; error: { message?: string; code?: string } | null }>) => void;
}) {
  const [weight, setWeight] = useState(props.exam.general?.weight_kg?.toString() ?? "");
  const [height, setHeight] = useState(props.exam.general?.height_cm?.toString() ?? "");
  const [complaint, setComplaint] = useState(props.exam.general?.complaint ?? "");
  const [physical, setPhysical] = useState(props.exam.general?.physical_findings ?? "");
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
      if (!check.ok) return;
      props.onSave(rpc("save_general", {
        p_examination_id: props.exam.id,
        p_expected_version: props.exam.version,
        p_mutation_id: newMutationId(),
        p_weight: weight === "" ? null : Number(weight),
        p_height: height === "" ? null : Number(height),
        p_complaint: complaint,
        p_physical: physical,
        p_other: other,
      }));
    }}>
      <h3>Umum</h3>
      <label>Berat (kg)<input inputMode="decimal" value={weight} disabled={props.readOnly} onChange={(event) => setWeight(event.target.value)} /></label>
      <label>Tinggi (cm)<input inputMode="decimal" value={height} disabled={props.readOnly} onChange={(event) => setHeight(event.target.value)} /></label>
      <label>IMT/BMI (kg/m²)<input readOnly aria-label="IMT" value={view.bmiText} /></label>
      <label>z IMT/U<input readOnly aria-label="z IMT/U" value={view.zText} /></label>
      <p><strong>{STATUS_GIZI_HEADING}</strong><br />{view.statusText}</p>
      {check.errors.map((item) => <p key={item} className="danger">{item}</p>)}
      {props.warnings.map((item) => <p key={item} className="warn">{item}</p>)}
      <label>Keluhan<textarea value={complaint} disabled={props.readOnly} onChange={(event) => setComplaint(event.target.value)} /></label>
      <label>Pemeriksaan fisik<textarea value={physical} disabled={props.readOnly} onChange={(event) => setPhysical(event.target.value)} /></label>
      <label>Temuan lain<textarea value={other} disabled={props.readOnly} onChange={(event) => setOther(event.target.value)} /></label>
      <button type="submit" disabled={props.readOnly || !check.ok}>Simpan umum</button>
    </form>
  );
}

function EntForm(props: {
  exam: ExamBundle;
  readOnly: boolean;
  onSave: (result: Promise<{ data: RpcResult | null; error: { message?: string; code?: string } | null }>) => void;
}) {
  const [performed, setPerformed] = useState(Boolean(props.exam.ent?.hearing_performed));
  const [method, setMethod] = useState(props.exam.ent?.hearing_method ?? "");
  const [right, setRight] = useState(props.exam.ent?.hearing_right ?? "");
  const [left, setLeft] = useState(props.exam.ent?.hearing_left ?? "");
  const [impression, setImpression] = useState(props.exam.ent?.hearing_impression ?? "tidak_dilakukan");
  const [notes, setNotes] = useState(props.exam.ent?.notes ?? "");
  const [findings, setFindings] = useState(props.exam.entFindings.map((finding) => `${finding.code}|${finding.side}`));
  const options = ["serumen|kanan", "serumen_sumbatan|kanan", "serumen_sumbatan|kiri", "kelainan_hidung|hidung", "hipertrofi_tonsil|tenggorok", "visualisasi_tidak_memungkinkan|kanan", "visualisasi_tidak_memungkinkan|kiri"];
  return (
    <form className="card" onSubmit={(event) => {
      event.preventDefault();
      props.onSave(rpc("upsert_ent", {
        p_examination_id: props.exam.id,
        p_expected_version: props.exam.version,
        p_mutation_id: newMutationId(),
        p_payload: {
          hearing_performed: performed,
          hearing_method: performed ? method : null,
          hearing_right: performed ? right : null,
          hearing_left: performed ? left : null,
          hearing_impression: performed ? impression : "tidak_dilakukan",
          notes,
          findings: findings.map((item) => {
            const [code, side] = item.split("|");
            return { code, side, detail: null };
          }),
        },
      }));
    }}>
      <h3>THT</h3>
      <label><input type="checkbox" checked={performed} disabled={props.readOnly} onChange={(event) => { setPerformed(event.target.checked); if (!event.target.checked) setImpression("tidak_dilakukan"); }} /> Pemeriksaan pendengaran dilakukan</label>
      {performed && (
        <>
          <label>Metode<input value={method} disabled={props.readOnly} onChange={(event) => setMethod(event.target.value)} /></label>
          <label>Kanan<input value={right} disabled={props.readOnly} onChange={(event) => setRight(event.target.value)} /></label>
          <label>Kiri<input value={left} disabled={props.readOnly} onChange={(event) => setLeft(event.target.value)} /></label>
          <label>Kesan pendengaran
            <select value={impression} disabled={props.readOnly} onChange={(event) => setImpression(event.target.value)}>
              <option value="tidak_dilakukan">Tidak dilakukan</option>
              <option value="normal">Normal</option>
              <option value="kelainan">Ada temuan</option>
            </select>
          </label>
        </>
      )}
      <div className="chips">
        {options.map((item) => (
          <button type="button" key={item} className={findings.includes(item) ? "on" : ""} disabled={props.readOnly} onClick={() => setFindings((current) => current.includes(item) ? current.filter((value) => value !== item) : [...current, item])}>{item}</button>
        ))}
      </div>
      <label>Catatan<textarea value={notes} disabled={props.readOnly} onChange={(event) => setNotes(event.target.value)} /></label>
      <button type="submit" disabled={props.readOnly}>Simpan THT</button>
    </form>
  );
}

function EyeForm(props: {
  exam: ExamBundle;
  readOnly: boolean;
  onSave: (result: Promise<{ data: RpcResult | null; error: { message?: string; code?: string } | null }>) => void;
}) {
  const [od, setOd] = useState(props.exam.eye?.visus_od ?? "");
  const [os, setOs] = useState(props.exam.eye?.visus_os ?? "");
  const [method, setMethod] = useState(props.exam.eye?.method ?? "Snellen");
  const [correction, setCorrection] = useState(props.exam.eye?.correction ?? "tanpa_koreksi");
  const [findings, setFindings] = useState(props.exam.eyeFindings.map((finding) => `${finding.code}|${finding.side}`));
  const odOk = od === "" || isValidVisus(od);
  const osOk = os === "" || isValidVisus(os);
  return (
    <form className="card" onSubmit={(event) => {
      event.preventDefault();
      if (!odOk || !osOk) return;
      props.onSave(rpc("upsert_eye", {
        p_examination_id: props.exam.id,
        p_expected_version: props.exam.version,
        p_mutation_id: newMutationId(),
        p_payload: {
          method,
          distance_m: 6,
          correction,
          visus_od: od || null,
          visus_os: os || null,
          refraction_performed: false,
          notes: "Tidak ada program pembagian kacamata.",
          findings: findings.map((item) => {
            const [code, side] = item.split("|");
            return { code, side, detail: null };
          }),
        },
      }));
    }}>
      <h3>Mata</h3>
      <p>Visus OD dan OS terpisah. Tidak ada fitur pembagian kacamata.</p>
      <label>Visus OD<input value={od} disabled={props.readOnly} onChange={(event) => setOd(event.target.value)} placeholder="6/6" /></label>
      <label>Visus OS<input value={os} disabled={props.readOnly} onChange={(event) => setOs(event.target.value)} placeholder="6/6" /></label>
      {!odOk && <p className="danger">Visus OD tidak dikenali.</p>}
      {!osOk && <p className="danger">Visus OS tidak dikenali.</p>}
      <label>Metode<input value={method} disabled={props.readOnly} onChange={(event) => setMethod(event.target.value)} /></label>
      <label>Koreksi
        <select value={correction} disabled={props.readOnly} onChange={(event) => setCorrection(event.target.value)}>
          <option value="tanpa_koreksi">Tanpa koreksi</option>
          <option value="dengan_koreksi">Dengan koreksi</option>
        </select>
      </label>
      <div className="chips">
        {["penurunan_visus|OD", "penurunan_visus|OS", "penurunan_visus|bilateral", "dugaan_refraksi|bilateral", "strabismus|bilateral"].map((item) => (
          <button type="button" key={item} className={findings.includes(item) ? "on" : ""} disabled={props.readOnly} onClick={() => setFindings((current) => current.includes(item) ? current.filter((value) => value !== item) : [...current, item])}>{item}</button>
        ))}
      </div>
      <button type="submit" disabled={props.readOnly || !odOk || !osOk}>Simpan mata</button>
    </form>
  );
}

function Workflow(props: {
  exam: ExamBundle;
  readOnly: boolean;
  canVerify: boolean;
  onSave: (result: Promise<{ data: RpcResult | null; error: { message?: string; code?: string } | null }>) => void;
}) {
  const [outcome, setOutcome] = useState(props.exam.status === "selesai" ? props.exam.outcome : "");
  const [recommendation, setRecommendation] = useState(props.exam.recommendation ?? "");
  const [reason, setReason] = useState(props.exam.not_done_reason ?? "");
  return (
    <div className="card">
      <h3>Status pos</h3>
      <label><input type="radio" name="outcome" checked={outcome === "normal"} disabled={props.readOnly} onChange={() => setOutcome("normal")} /> {NORMAL_OPTION_LABEL}</label>
      <label><input type="radio" name="outcome" checked={outcome === "kelainan"} disabled={props.readOnly} onChange={() => setOutcome("kelainan")} /> {KELAINAN_OPTION_LABEL}</label>
      <label>Anjuran
        <select value={recommendation} disabled={props.readOnly} onChange={(event) => setRecommendation(event.target.value)}>
          <option value="">Pilih</option>
          <option value="tidak_perlu_tindak_lanjut">Tidak perlu tindak lanjut</option>
          <option value="kontrol_rutin">Kontrol rutin</option>
          <option value="rujukan">Rujukan</option>
          <option value="segera">Segera</option>
        </select>
      </label>
      <button type="button" disabled={props.readOnly || (outcome !== "normal" && outcome !== "kelainan")} onClick={() => props.onSave(rpc("set_exam_workflow", {
        p_examination_id: props.exam.id,
        p_expected_version: props.exam.version,
        p_mutation_id: newMutationId(),
        p_status: "selesai",
        p_outcome: outcome,
        p_recommendation: recommendation,
        p_not_done_reason: null,
        p_normal_explicit: outcome === "normal",
      }))}>Tandai selesai</button>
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
