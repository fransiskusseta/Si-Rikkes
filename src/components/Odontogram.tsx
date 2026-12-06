import { useState } from "react";
import { archTileRows, chartRows, crownDirection, rootCount, sextantLabel, toothLayLabel, toothOnChart, toothShape, WISDOM_FDIS, wisdomShownInitially, wisdomToggleLabel, type Dentition } from "../lib/clinical/fdi";
import { PRESENCE_LABEL, type DentalFinding, type Hygiene, type Presence } from "../lib/clinical/odontogram";
import { FINDING_LABEL } from "../lib/report/labels";

const CHECKLIST: { code: DentalFinding["code"]; label: string; fillingHasCaries?: boolean }[] = [
  { code: "karies", label: "Karies" },
  { code: "karies_berulang", label: "Karies berulang" },
  { code: "tambalan", label: "Tambalan", fillingHasCaries: false },
  { code: "tambalan", label: "Tambalan dengan karies", fillingHasCaries: true },
  { code: "sisa_akar", label: "Sisa akar" },
  { code: "fraktur", label: "Fraktur" },
  { code: "goyang_patologis", label: "Gigi goyang" },
  { code: "resesi_gingiva", label: "Resesi gingiva" },
  { code: "kalkulus", label: "Karang gigi" },
  { code: "plak", label: "Plak" },
  { code: "gingivitis", label: "Radang gusi" },
  { code: "abses", label: "Abses" },
];

export function toothFindingCount(findings: { fdi?: number | null }[], fdi: number): number {
  return findings.filter((finding) => finding.fdi === fdi).length;
}

export function selectionAfterDentitionChange(selected: number | null, next: Dentition): number | null {
  if (selected == null || !toothOnChart(selected, next)) return null;
  return selected;
}

export function checklistMatch<T extends { id: string; code: string; fdi?: number | null; fillingHasCaries?: boolean | null }>(
  findings: T[],
  fdi: number,
  code: string,
  fillingHasCaries?: boolean,
): T | undefined {
  return findings.find((finding) => finding.fdi === fdi && finding.code === code && (fillingHasCaries == null || finding.fillingHasCaries === fillingHasCaries));
}

const PRESENCE = (Object.keys(PRESENCE_LABEL) as Presence[]).map((value) => ({ value, label: PRESENCE_LABEL[value] }));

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
  const [showEights, setShowEights] = useState(() => wisdomShownInitially(props.findings));
  const [selected, setSelected] = useState<number | null>(null);
  const arches = archTileRows(dentition, showEights);
  const hygiene = props.findings.find((finding) => finding.code === "kebersihan_mulut")?.hygiene ?? null;
  const selectedCount = selected == null ? 0 : toothFindingCount(props.findings, selected);

  function chooseDentition(next: Dentition) {
    setDentition(next);
    setSelected((current) => selectionAfterDentitionChange(current, next));
  }

  function toggleToothFinding(code: DentalFinding["code"], fillingHasCaries?: boolean) {
    if (selected == null || props.disabled) return;
    const existing = checklistMatch(props.findings, selected, code, fillingHasCaries);
    if (existing) props.onDelete(existing.id);
    else props.onAdd({ code, location: "gigi", fdi: selected, fillingHasCaries: fillingHasCaries ?? null });
  }

  return (
    <div className="card">
      <div className="row">
        <button type="button" className={dentition === "permanen" ? "" : "secondary"} onClick={() => chooseDentition("permanen")}>Gigi tetap</button>
        <button type="button" className={dentition === "sulung" ? "" : "secondary"} onClick={() => chooseDentition("sulung")}>Gigi susu</button>
        {dentition === "permanen" && (
          <button
            type="button"
            role="switch"
            aria-checked={showEights}
            className={`secondary wisdom-switch${showEights ? " on" : ""}`}
            onClick={() => {
              setShowEights((current) => {
                if (current) {
                  setSelected((selected) => selected != null && (WISDOM_FDIS as readonly number[]).includes(selected) ? null : selected);
                }
                return !current;
              });
            }}
          >
            {wisdomToggleLabel(showEights)}
          </button>
        )}
      </div>
      <p className="muted">Baris pertama tiap rahang adalah kanan pasien. Warna hanya penanda; daftar temuan di bawah tetap yang berlaku.</p>
      {arches.map((arch) => (
        <section key={arch.arch}>
          <div className="arch-label">{arch.arch}</div>
          {arch.rows.map((row) => (
            <div key={row[0]} className={`tooth-row${row.length === 5 ? " five" : ""}${row.length === 8 ? " eight" : ""}`}>
              {row.map((fdi) => {
                const count = toothFindingCount(props.findings, fdi);
                return (
                  <button type="button" key={fdi} aria-pressed={selected === fdi} className={`tooth-tile${count > 0 ? " has" : ""}${selected === fdi ? " selected" : ""}`} onClick={() => setSelected(fdi)}>
                    <ToothFigure fdi={fdi} marked={count > 0} />
                    <span className="fdi">{fdi}</span>
                    <span className="count">{count} temuan</span>
                  </button>
                );
              })}
            </div>
          ))}
        </section>
      ))}
      {selected != null && (
        <div>
          <div className="tooth-panel-head">
            <h3>Gigi {selected} · {selectedCount} temuan</h3>
          </div>
          <label>
            Status keberadaan
            <select
              aria-label="Status keberadaan"
              value={props.teeth.find((tooth) => tooth.fdi === selected)?.presence ?? ""}
              disabled={props.disabled}
              onChange={(event) => props.onPresence(selected, event.target.value as Presence)}
            >
              <option value="">Belum dicatat (bukan sehat)</option>
              {PRESENCE.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>
          <div>
            {CHECKLIST.map((item) => {
              const on = checklistMatch(props.findings, selected, item.code, item.fillingHasCaries) != null;
              return (
                <button type="button" role="checkbox" aria-checked={on} key={`${item.code}-${item.fillingHasCaries ?? "any"}`} className={`tooth-check${on ? " on" : ""}`} disabled={props.disabled} onClick={() => toggleToothFinding(item.code, item.fillingHasCaries)}>
                  <span className="box" aria-hidden="true">{on ? "✓" : ""}</span>
                  <span>{item.label}</span>
                </button>
              );
            })}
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
            const full = chartRows(dentition);
            const fdis = [...full.upper.flat(), ...full.lower.flat()];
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
      <h3>Daftar temuan</h3>
      <ul className="finding-list">
        {props.findings.map((finding) => (
          <li key={finding.id}>
            {FINDING_LABEL[finding.code] ?? finding.code} {finding.fdi ? toothLayLabel(finding.fdi) : finding.sextant || finding.site || finding.hygiene || ""}
            <button type="button" className="secondary" disabled={props.disabled} onClick={() => props.onDelete(finding.id)}>Hapus temuan ini</button>
          </li>
        ))}
        {props.findings.length === 0 && <li>Belum ada temuan.</li>}
      </ul>
    </div>
  );
}

function ToothFigure(props: { fdi: number; marked: boolean }) {
  const shape = toothShape(props.fdi) ?? "molar";
  const crown = crownDirection(props.fdi);
  const roots = rootCount(props.fdi) ?? 1;
  const wide = shape === "molar" || shape === "premolar";
  const height = 84;
  return (
    <svg className={`tooth-glyph ${shape}`} viewBox={`0 0 ${wide ? 88 : 64} ${height}`} data-shape={shape} data-crown={crown} data-roots={roots} aria-hidden="true">
      <g transform={crown === "down" ? `translate(0 ${height}) scale(1 -1)` : undefined}>
        <Roots shape={shape} roots={roots} />
        <Crown shape={shape} />
        {props.marked && <rect className="band" x={wide ? 18 : 16} y="16" width={wide ? 52 : 32} height="8" rx="3" />}
      </g>
    </svg>
  );
}

function Crown(props: { shape: "incisor" | "canine" | "premolar" | "molar" }) {
  if (props.shape === "incisor") {
    return <path className="crown" d="M18 16h28c2 0 4 2 4 6 0 8-2 14-6 16H20c-4-2-6-8-6-16 0-4 2-6 4-6z" />;
  }
  if (props.shape === "canine") {
    return <path className="crown" d="M32 2l16 24c2 4 1 10-4 12H20c-5-2-6-8-4-12z" />;
  }
  if (props.shape === "premolar") {
    return <path className="crown" d="M10 24 24 6l20 14L64 6l14 18c2 6 0 12-6 14H16c-6-2-8-8-6-14z" />;
  }
  return <path className="crown" d="M8 24 20 6l14 12 16-10 16 12 12-12 8 16c2 8-2 14-8 16H14c-6-2-8-8-6-16z" />;
}

function Roots(props: { shape: "incisor" | "canine" | "premolar" | "molar"; roots: number }) {
  if (props.shape === "molar" && props.roots === 3) {
    return (
      <>
        <path className="root" d="M16 38h12c1 12 0 28-2 38h-8c-2-10-3-26-2-38z" />
        <path className="root" d="M38 38h12c1 14 0 28-2 38h-8c-2-10-3-24-2-38z" />
        <path className="root" d="M60 38h12c1 12 0 28-2 38h-8c-2-10-3-26-2-38z" />
      </>
    );
  }
  if (props.shape === "molar") {
    return (
      <>
        <path className="root" d="M18 38h16c2 14 0 30-3 40h-10c-3-10-5-26-3-40z" />
        <path className="root" d="M54 38h16c2 14 0 30-3 40h-10c-3-10-5-26-3-40z" />
      </>
    );
  }
  const x = props.shape === "premolar" ? 36 : 26;
  const width = props.shape === "premolar" ? 16 : 12;
  return <path className="root" d={`M${x} 36h${width}c2 14 1 30-2 42h-${width - 4}c-3-12-4-28-2-42z`} />;
}
