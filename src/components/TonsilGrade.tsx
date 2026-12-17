import { useState } from "react";
import { TONSIL_GRADES, type TonsilGrade } from "../lib/clinical/tapExam";

/** One open-mouth view. The patient's right tonsil is on the viewer's left. */
export function OropharynxPicker(props: {
  kanan: TonsilGrade | null;
  kiri: TonsilGrade | null;
  disabled?: boolean;
  onChange: (side: "kanan" | "kiri", grade: TonsilGrade | null) => void;
}) {
  const [open, setOpen] = useState<"kanan" | "kiri" | null>(null);
  const activeGrade = open == null ? null : props[open];

  function choose(grade: TonsilGrade) {
    if (open == null || props.disabled) return;
    props.onChange(open, props[open] === grade ? null : grade);
  }

  return (
    <div className="oropharynx">
      <p className="muted">Ketuk tonsil yang ada kelainan. Sisi yang tidak diketuk dihitung normal. Kanan pasien ada di kiri gambar.</p>
      <div className="mouth" role="group" aria-label="Orofaring">
        <OropharynxArt kanan={props.kanan} kiri={props.kiri} open={open} />
        <TonsilHit side="kanan" grade={props.kanan} open={open === "kanan"} disabled={props.disabled} onOpen={() => setOpen("kanan")} />
        <TonsilHit side="kiri" grade={props.kiri} open={open === "kiri"} disabled={props.disabled} onOpen={() => setOpen("kiri")} />
      </div>
      {open != null && (
        <div className="tonsil-panel" role="group" aria-label={`Ukuran tonsil ${open}`}>
          <p>Tonsil {open}</p>
          <div className="tonsil-grades">
            {TONSIL_GRADES.map((item) => {
              const selected = activeGrade === item.grade;
              return (
                <button
                  key={item.code}
                  type="button"
                  className={selected ? "tonsil-grade on" : "tonsil-grade"}
                  disabled={props.disabled}
                  aria-pressed={selected}
                  aria-label={item.label}
                  onClick={() => choose(item.grade)}
                >
                  <span className="name">T{item.grade}</span>
                  <span className="cap">{item.caption}</span>
                </button>
              );
            })}
          </div>
          {activeGrade != null && (
            <button type="button" className="secondary" disabled={props.disabled} onClick={() => props.onChange(open, null)}>Hapus temuan, sisi ini normal</button>
          )}
        </div>
      )}
    </div>
  );
}

function TonsilHit(props: {
  side: "kanan" | "kiri";
  grade: TonsilGrade | null;
  open: boolean;
  disabled?: boolean;
  onOpen: () => void;
}) {
  const abnormal = props.grade === 3 || props.grade === 4;
  const className = ["tonsil-hit", props.side, props.open ? "open" : "", abnormal ? "abnormal" : "", props.grade != null && !abnormal ? "marked" : ""].filter(Boolean).join(" ");
  return (
    <button type="button" className={className} disabled={props.disabled} aria-pressed={props.open} aria-label={`Tonsil ${props.side}`} onClick={props.onOpen}>
      <span className="sr-only">{props.side === "kanan" ? "Kanan" : "Kiri"} {props.grade == null ? "Normal" : `T${props.grade}`}</span>
    </button>
  );
}

/** Brodsky-style original diagram. An untouched side is drawn as T1. */
export function OropharynxArt(props: { kanan: TonsilGrade | null; kiri: TonsilGrade | null; open?: "kanan" | "kiri" | null }) {
  return (
    <svg className="oropharynx-art" viewBox="0 0 340 300" role="img" aria-label="Gambar orofaring">
      <MouthShell />
      <SideAnatomy side="kanan" grade={props.kanan ?? 1} hot={props.open === "kanan"} abnormal={(props.kanan ?? 0) >= 3} />
      <SideAnatomy side="kiri" grade={props.kiri ?? 1} hot={props.open === "kiri"} abnormal={(props.kiri ?? 0) >= 3} />
      <path d="M158 108c-2 28-4 48 12 68 16-20 14-40 12-68-6-6-18-6-24 0z" fill="#e7a3ab" stroke="#8d4d57" strokeWidth="1.2" />
      <path d="M166 118c2 18 2 32 6 46" fill="none" stroke="#f3cfd4" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M46 214c28 36 220 36 248 0-36 18-212 18-248 0z" fill="#e07f8c" stroke="#8d4d57" strokeWidth="1.2" />
      <path d="M78 222c40 14 144 14 184 0" fill="none" stroke="#c45b6c" strokeWidth="1" strokeLinecap="round" />
      <text x="78" y="26" textAnchor="middle" className="side-label">Kanan</text>
      <text x="262" y="26" textAnchor="middle" className="side-label">Kiri</text>
    </svg>
  );
}

function MouthShell() {
  return (
    <g>
      <path d="M28 78c8-46 276-46 284 0 6 54-8 128-46 162-38 28-148 28-192 0C36 206 22 132 28 78z" fill="#f6ddd6" stroke="#7c514b" strokeWidth="1.6" />
      <path d="M62 86c28-28 188-28 216 0-24 16-192 16-216 0z" fill="#f4f7f8" stroke="#e4d5d2" strokeWidth="1" />
      <path d="M86 84c8 10 8 10 16 0M118 76c8 12 10 12 18 0M158 72c8 12 10 12 18 0M204 76c8 12 10 12 18 0M238 84c8 10 8 10 16 0" fill="none" stroke="#d9e2e4" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M58 102c36-34 188-34 224 0 8 18-18 34-46 28-28-8-104-8-132 0-28 6-54-10-46-28z" fill="#f0c4bc" stroke="#c48984" strokeWidth="1.1" />
      <ellipse cx="170" cy="158" rx="34" ry="46" fill="#e7b4ae" />
    </g>
  );
}

function SideAnatomy(props: { side: "kanan" | "kiri"; grade: TonsilGrade; hot: boolean; abnormal: boolean }) {
  const mirror = props.side === "kiri" ? "translate(340 0) scale(-1 1)" : undefined;
  return (
    <g transform={mirror}>
      {props.hot && <ellipse cx="104" cy="156" rx="52" ry="58" fill={props.abnormal ? "#f6c1b8" : "#d7efe6"} opacity="0.85" />}
      <TonsilShape grade={props.grade} />
      <path d="M100 102c-26 30-28 80-2 114" fill="none" stroke="#d07d88" strokeWidth="10" strokeLinecap="round" />
      <path d="M126 112c10 30 6 64-10 98" fill="none" stroke="#e09aa2" strokeWidth="6" strokeLinecap="round" />
    </g>
  );
}

function TonsilShape(props: { grade: TonsilGrade }) {
  if (props.grade === 0) return null;
  const reach = { 1: 98, 2: 126, 3: 150, 4: 166 }[props.grade];
  const lat = props.grade === 1 ? 76 : 84;
  const top = 124;
  const bot = 192;
  const mid = (top + bot) / 2;
  const fill = props.grade >= 3 ? "#b43346" : "#c86b78";
  const d = `M ${lat} ${top + 10}
    C ${lat - 8} ${mid - 10}, ${lat - 4} ${bot - 8}, ${(lat + reach) / 2} ${bot}
    C ${reach - 12} ${bot + 6}, ${reach + 2} ${bot - 18}, ${reach} ${mid}
    C ${reach + 1} ${top + 22}, ${reach - 14} ${top - 2}, ${(lat + reach) / 2} ${top}
    C ${lat + 12} ${top + 2}, ${lat + 2} ${top + 2}, ${lat} ${top + 10} Z`;
  const crypts = props.grade === 1 ? [98] : props.grade === 2 ? [98, 112] : [100, 116, 132];
  return (
    <g>
      <path d={d} fill={fill} stroke="#8a3e4a" strokeWidth="1.15" />
      {crypts.filter((x) => x < reach - 4).map((x) => (
        <circle key={x} cx={x} cy={mid - 4} r={props.grade >= 3 ? 2.2 : 1.6} fill="#9a4552" />
      ))}
    </g>
  );
}
