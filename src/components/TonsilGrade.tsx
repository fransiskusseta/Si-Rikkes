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
        <TonsilHit side="kanan" grade={props.kanan} open={open === "kanan"} disabled={props.disabled} onOpen={() => setOpen("kanan")} />
        <div className="uvula" aria-hidden="true" />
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
  const className = ["tonsil-hit", props.open ? "open" : "", abnormal ? "abnormal" : "", props.grade != null && !abnormal ? "marked" : ""].filter(Boolean).join(" ");
  return (
    <button type="button" className={className} disabled={props.disabled} aria-pressed={props.open} aria-label={`Tonsil ${props.side}`} onClick={props.onOpen}>
      <span className="side-name">{props.side === "kanan" ? "Kanan" : "Kiri"}</span>
      <TonsilMark grade={props.grade} />
      <span className="side-state">{props.grade == null ? "Normal" : `T${props.grade}`}</span>
    </button>
  );
}

function TonsilMark(props: { grade: TonsilGrade | null }) {
  const size = props.grade == null ? 0 : [4, 8, 12, 16, 20][props.grade];
  return (
    <svg viewBox="0 0 64 56" aria-hidden="true">
      <path d="M8 18c8 16 40 16 48 0" fill="none" stroke="#a56a62" strokeWidth="1.4" />
      {size === 0 ? (
        <path d="M22 34c4 3 16 3 20 0" fill="none" stroke="#c9a39a" strokeWidth="1.6" />
      ) : (
        <ellipse cx="32" cy="36" rx={size} ry={size * 0.85} fill="#e7a3ad" stroke="#8a4450" strokeWidth="1.2" />
      )}
    </svg>
  );
}
