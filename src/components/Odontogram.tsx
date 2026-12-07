import { useState } from "react";
import { archTileRows, crownDirection, rootCount, sextantLabel, toothLayLabel, toothOnChart, toothShape, WISDOM_FDIS, wisdomShownInitially, wisdomToggleLabel, type Dentition } from "../lib/clinical/fdi";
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
  onFinish: () => void;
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
    <div className="card odontogram">
      <ToothPaint />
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
      <div className="tooth-grid">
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
                    {count > 0 && <span className="count">{count} temuan</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </section>
      ))}
      </div>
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
      <p className="muted">{indexPlain(props.indexLabel)}</p>
      <div className="row">
        <button
          type="button"
          disabled={props.disabled}
          onClick={() => {
            if (window.confirm("Gigi yang belum dicatat pada gigi tetap, termasuk gigi 8, dan pada gigi susu akan ditandai ada dan sehat. Temuan yang sudah ada tidak dihapus. Pemeriksaan gigi ditandai selesai dan disimpan.")) {
              props.onFinish();
            }
          }}
        >
          Selesai periksa gigi — gigi lain sehat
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

const TOOTH_BOX = 100;

function indexPlain(label: string): string {
  if (label.includes("lengkap")) return "Indeks lengkap: gigi yang dicatat sudah cukup, jadi dmft dan DMFT dihitung.";
  if (label.includes("parsial")) return "Indeks belum lengkap: dmft dan DMFT belum dihitung. Tekan tombol selesai jika gigi lain sehat.";
  return "Indeks belum tersedia: belum ada gigi yang dicatat, jadi dmft dan DMFT belum dihitung.";
}

function ToothPaint() {
  return (
    <svg className="tooth-defs" width="0" height="0" aria-hidden="true">
      <defs>
        <linearGradient id="enamel" x1="18%" y1="0%" x2="82%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="46%" stopColor="#f7f2ea" />
          <stop offset="100%" stopColor="#e6d5c4" />
        </linearGradient>
        <linearGradient id="enamel-pink" x1="18%" y1="0%" x2="84%" y2="100%">
          <stop offset="0%" stopColor="#ffe3eb" />
          <stop offset="48%" stopColor="#f6b7c8" />
          <stop offset="100%" stopColor="#e48aa4" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function ToothFigure(props: { fdi: number; marked: boolean }) {
  const shape = toothShape(props.fdi) ?? "molar";
  const crown = crownDirection(props.fdi);
  const roots = rootCount(props.fdi) ?? 1;
  const drawing = TOOTH_DRAWING[shape];
  const rootPaths = shape === "molar" && roots === 3 ? drawing.rootsUpper : drawing.roots;
  return (
    <svg className={`tooth-glyph ${shape}`} viewBox={`0 0 ${drawing.width} ${TOOTH_BOX}`} data-shape={shape} data-crown={crown} data-roots={roots} aria-hidden="true">
      <g transform={crown === "down" ? `translate(0 ${TOOTH_BOX}) scale(1 -1)` : undefined}>
        {rootPaths.map((path) => <path key={path} className="root" d={path} />)}
        <path className="crown" d={drawing.crown} />
        <path className="shade" d={drawing.shade} />
        <ellipse className="shine" cx={drawing.shine.cx} cy={drawing.shine.cy} rx={drawing.shine.rx} ry={drawing.shine.ry} />
        {props.marked && <rect className="band" x={drawing.band.x} y={drawing.band.y} width={drawing.band.w} height="8" rx="4" />}
      </g>
    </svg>
  );
}

const TOOTH_DRAWING = {
  incisor: {
    width: 58,
    crown: "M16 20C12 12 18 4 29 4C40 4 46 12 42 20C48 32 46 44 38 50C33 53 25 53 20 50C12 44 10 32 16 20Z",
    roots: ["M22 46C20 62 22 80 27 94C29 98 31 98 33 94C38 80 40 62 38 46Z"],
    rootsUpper: ["M22 46C20 62 22 80 27 94C29 98 31 98 33 94C38 80 40 62 38 46Z"],
    shade: "M34 16C40 20 42 32 38 44C36 36 34 26 34 16Z",
    shine: { cx: 24, cy: 18, rx: 7, ry: 9 },
    band: { x: 16, y: 28, w: 26 },
  },
  canine: {
    width: 64,
    crown: "M32 2C46 12 54 26 50 42C47 54 40 58 32 58C24 58 17 54 14 42C10 26 18 12 32 2Z",
    roots: ["M24 52C22 70 24 86 30 98C32 101 34 101 36 98C42 86 44 70 42 52Z"],
    rootsUpper: ["M24 52C22 70 24 86 30 98C32 101 34 101 36 98C42 86 44 70 42 52Z"],
    shade: "M40 18C48 26 50 40 44 52C42 40 40 28 40 18Z",
    shine: { cx: 26, cy: 20, rx: 7, ry: 10 },
    band: { x: 18, y: 30, w: 28 },
  },
  premolar: {
    width: 78,
    crown: "M12 34C8 20 18 6 30 10C36 12 38 20 39 24C42 18 48 8 58 8C70 8 76 20 72 36C76 48 68 58 54 60L26 60C14 58 6 48 12 34Z",
    roots: ["M30 56C28 74 32 90 37 98C39 101 41 101 43 98C48 90 52 74 50 56Z"],
    rootsUpper: ["M30 56C28 74 32 90 37 98C39 101 41 101 43 98C48 90 52 74 50 56Z"],
    shade: "M48 16C58 22 62 36 56 52C52 40 48 26 48 16Z",
    shine: { cx: 28, cy: 20, rx: 8, ry: 10 },
    band: { x: 20, y: 32, w: 38 },
  },
  molar: {
    width: 96,
    crown: "M18 58C8 54 4 40 8 26C12 14 22 8 32 12C38 14 42 22 48 20C54 16 58 8 68 12C78 16 86 26 84 40C86 52 76 62 62 64C46 66 28 64 18 58Z",
    roots: [
      "M22 56C14 70 14 86 22 98C26 102 30 98 28 92C30 78 34 66 36 56Z",
      "M58 56C60 68 62 82 68 94C72 100 78 100 76 92C82 78 80 66 72 56Z",
    ],
    rootsUpper: [
      "M12 56C6 72 8 88 16 98C20 102 24 98 22 90C24 76 28 64 30 56Z",
      "M40 58C38 74 40 90 46 100C50 104 54 100 52 92C54 78 56 66 52 58Z",
      "M66 56C68 68 70 84 76 96C80 102 86 100 84 92C88 78 86 66 78 56Z",
    ],
    shade: "M58 18C72 24 80 38 72 54C66 42 60 28 58 18Z",
    shine: { cx: 34, cy: 22, rx: 10, ry: 11 },
    band: { x: 22, y: 34, w: 52 },
  },
} as const;
