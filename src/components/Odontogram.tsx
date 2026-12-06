import { useState } from "react";
import { chartRows, patientSide, sextantLabel, toothLayLabel, type Dentition } from "../lib/clinical/fdi";
import type { DentalFinding, Hygiene, Presence } from "../lib/clinical/odontogram";

const TOOTH_CODES: { code: DentalFinding["code"]; label: string }[] = [
  { code: "karies", label: "Karies" },
  { code: "karies_berulang", label: "Karies berulang" },
  { code: "sisa_akar", label: "Sisa akar" },
  { code: "fraktur", label: "Fraktur" },
  { code: "goyang_patologis", label: "Goyang" },
  { code: "resesi_gingiva", label: "Resesi" },
  { code: "kalkulus", label: "Karang gigi" },
  { code: "plak", label: "Plak" },
  { code: "gingivitis", label: "Radang gusi" },
  { code: "abses", label: "Abses" },
];

const PRESENCE: { value: Presence; label: string }[] = [
  { value: "ada", label: "Ada" },
  { value: "belum_erupsi", label: "Belum erupsi" },
  { value: "hilang_karies", label: "Hilang karena karies" },
  { value: "hilang_fisiologis", label: "Tanggal fisiologis" },
  { value: "hilang_lain", label: "Hilang, sebab lain" },
  { value: "persistensi", label: "Persistensi" },
  { value: "gangguan_erupsi", label: "Gangguan erupsi" },
];

export function Odontogram(props: {
  teeth: { fdi: number; presence: string }[];
  findings: DentalFinding[];
  disabled: boolean;
  explicitNormal: boolean;
  protocolComplete: boolean;
  indexLabel: string;
  onAdd: (finding: Omit<DentalFinding, "id">) => void;
  onDelete: (id: string) => void;
  onPresence: (fdi: number, presence: Presence) => void;
  onHygiene: (hygiene: Hygiene) => void;
  onProtocol: (complete: boolean) => void;
  onExplicit: (fdis: number[]) => void;
}) {
  const [dentition, setDentition] = useState<Dentition>("permanen");
  const [mode, setMode] = useState<"gigi" | "temuan">("gigi");
  const [selected, setSelected] = useState<number | null>(null);
  const [brush, setBrush] = useState<DentalFinding["code"]>("karies");
  const rows = chartRows(dentition);
  const hygiene = props.findings.find((finding) => finding.code === "kebersihan_mulut")?.hygiene ?? null;

  function paint(fdi: number) {
    if (props.disabled) return;
    if (mode === "gigi") {
      setSelected(fdi);
      return;
    }
    props.onAdd({ code: brush, location: "gigi", fdi, fillingHasCaries: brush === "tambalan" ? false : null });
  }

  function toggleToothFinding(code: DentalFinding["code"], extra?: Partial<DentalFinding>) {
    if (selected == null) return;
    const existing = props.findings.find(
      (finding) => finding.fdi === selected && finding.code === code && (extra?.fillingHasCaries == null || finding.fillingHasCaries === extra.fillingHasCaries),
    );
    if (existing && extra?.fillingHasCaries == null) props.onDelete(existing.id);
    else if (existing && extra?.fillingHasCaries != null) props.onDelete(existing.id);
    else props.onAdd({ code, location: "gigi", fdi: selected, ...extra });
  }

  return (
    <div className="card">
      <div className="row">
        <button type="button" className={dentition === "permanen" ? "" : "secondary"} onClick={() => setDentition("permanen")}>Gigi tetap</button>
        <button type="button" className={dentition === "sulung" ? "" : "secondary"} onClick={() => setDentition("sulung")}>Gigi susu</button>
        <button type="button" className="secondary" onClick={() => setMode(mode === "gigi" ? "temuan" : "gigi")}>
          {mode === "gigi" ? "Mode: pilih gigi dulu" : "Mode: pilih temuan dulu"}
        </button>
      </div>
      <p className="muted">Sisi kiri layar adalah kanan pasien. Warna hanya penanda; daftar temuan di bawah tetap yang berlaku.</p>
      {mode === "temuan" && (
        <div className="chips">
          {TOOTH_CODES.map((item) => (
            <button type="button" key={item.code} className={brush === item.code ? "on" : ""} onClick={() => setBrush(item.code)}>{item.label}</button>
          ))}
        </div>
      )}
      <div className="side-label"><span>Kanan pasien</span><span>Kiri pasien</span></div>
      <Arch rows={rows.upper} teeth={props.teeth} findings={props.findings} selected={selected} onPick={paint} />
      <Arch rows={rows.lower} teeth={props.teeth} findings={props.findings} selected={selected} onPick={paint} />
      {selected != null && mode === "gigi" && (
        <div>
          <h3>{toothLayLabel(selected)} · sisi {patientSide(selected)}</h3>
          <label>
            Status keberadaan
            <select
              value={props.teeth.find((tooth) => tooth.fdi === selected)?.presence ?? ""}
              disabled={props.disabled}
              onChange={(event) => props.onPresence(selected, event.target.value as Presence)}
            >
              <option value="">Belum dicatat (bukan sehat)</option>
              {PRESENCE.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>
          <div className="chips">
            {TOOTH_CODES.map((item) => {
              const on = props.findings.some((finding) => finding.fdi === selected && finding.code === item.code);
              return <button type="button" key={item.code} className={on ? "on" : ""} disabled={props.disabled} onClick={() => toggleToothFinding(item.code)}>{item.label}</button>;
            })}
            <button type="button" className={props.findings.some((f) => f.fdi === selected && f.code === "tambalan" && f.fillingHasCaries === false) ? "on" : ""} disabled={props.disabled} onClick={() => toggleToothFinding("tambalan", { fillingHasCaries: false })}>Tambalan tanpa karies</button>
            <button type="button" className={props.findings.some((f) => f.fdi === selected && f.code === "tambalan" && f.fillingHasCaries === true) ? "on" : ""} disabled={props.disabled} onClick={() => toggleToothFinding("tambalan", { fillingHasCaries: true })}>Tambalan dengan karies</button>
          </div>
        </div>
      )}
      <h3>Sextant</h3>
      <p className="muted">Lokasi sederhana, bukan indeks periodontal WHO.</p>
      {(["kalkulus", "plak", "gingivitis"] as const).map((code) => (
        <div key={code} className="chips">
          <strong>{code === "kalkulus" ? "Karang gigi" : code === "plak" ? "Plak" : "Radang gusi"}</strong>
          {["S1", "S2", "S3", "S4", "S5", "S6"].map((sextant) => {
            const existing = props.findings.find((finding) => finding.code === code && finding.sextant === sextant);
            return (
              <button
                type="button"
                key={sextant}
                className={existing ? "on" : ""}
                disabled={props.disabled}
                onClick={() => existing ? props.onDelete(existing.id) : props.onAdd({ code, location: "sextant", sextant })}
              >
                {sextantLabel(sextant)}
              </button>
            );
          })}
        </div>
      ))}
      <h3>Kebersihan mulut</h3>
      <div className="chips">
        {(["baik", "sedang", "buruk"] as const).map((value) => (
          <button type="button" key={value} className={hygiene === value ? "on" : ""} disabled={props.disabled} onClick={() => props.onHygiene(value)}>{value}</button>
        ))}
      </div>
      <p>{props.indexLabel}</p>
      <div className="row">
        <button
          type="button"
          className="secondary"
          disabled={props.disabled}
          onClick={() => {
            const fdis = [...rows.upper.flat(), ...rows.lower.flat()];
            if (window.confirm("Gigi pada bagan ini yang belum punya status akan ditandai ada. Temuan yang sudah ada tidak dihapus.")) {
              props.onExplicit(fdis);
            }
          }}
        >
          Tandai gigi bagan ini yang belum tercatat sebagai diperiksa
        </button>
        <button type="button" className="secondary" disabled={props.disabled} onClick={() => props.onProtocol(!props.protocolComplete)}>
          {props.protocolComplete ? "Protokol lengkap: ya" : "Tandai protokol gigi lengkap"}
        </button>
      </div>
      {props.explicitNormal && <p className="muted">Pernyataan eksplisit sudah tercatat. Gigi tanpa catatan tetap bukan otomatis sehat sebelum tombol ini dipakai.</p>}
      <h3>Daftar temuan</h3>
      <ul className="finding-list">
        {props.findings.map((finding) => (
          <li key={finding.id}>
            {finding.code} {finding.fdi ? toothLayLabel(finding.fdi) : finding.sextant || finding.site || finding.hygiene || ""}
            <button type="button" className="secondary" disabled={props.disabled} onClick={() => props.onDelete(finding.id)}>Hapus temuan ini</button>
          </li>
        ))}
        {props.findings.length === 0 && <li>Belum ada temuan. Kosong bukan berarti normal.</li>}
      </ul>
    </div>
  );
}

function Arch(props: {
  rows: number[][];
  teeth: { fdi: number; presence: string }[];
  findings: DentalFinding[];
  selected: number | null;
  onPick: (fdi: number) => void;
}) {
  return (
    <div className="arch">
      {props.rows.map((row) => (
        <div key={row[0]}>
          {row.map((fdi) => {
            const has = props.findings.some((finding) => finding.fdi === fdi);
            return (
              <button type="button" key={fdi} className={`tooth${has ? " has" : ""}${props.selected === fdi ? " selected" : ""}`} onClick={() => props.onPick(fdi)}>
                {fdi}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
