import { TONSIL_GRADES, type TonsilGrade } from "../lib/clinical/tapExam";

/** Original schematic: uvula in the midline, arches, tonsils growing with the grade. */
export function OropharynxIcon(props: { grade: TonsilGrade }) {
  const size = [3, 6, 9, 12, 15][props.grade];
  return (
    <svg viewBox="0 0 72 48" aria-hidden="true">
      <path d="M8 8c10-8 46-8 56 0 4 10 2 22-6 30-10 8-34 8-44 0C6 30 4 18 8 8z" fill="#f6e4dc" stroke="#6b433c" strokeWidth="1.25" />
      <path d="M36 10c1.2 5 1.2 10 0 16" fill="none" stroke="#c46b78" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M24 16c-6 6-6 14 0 20M48 16c6 6 6 14 0 20" fill="none" stroke="#a56a62" strokeWidth="1.2" />
      {props.grade === 0 ? (
        <>
          <path d="M22 28c2 2 4 2 6 0M44 28c2 2 4 2 6 0" fill="none" stroke="#c9a39a" strokeWidth="1.2" />
        </>
      ) : (
        <>
          <ellipse cx={28 - size / 8} cy="30" rx={size / 2} ry={size * 0.62} fill="#e7a3ad" stroke="#8a4450" strokeWidth="1" />
          <ellipse cx={44 + size / 8} cy="30" rx={size / 2} ry={size * 0.62} fill="#e7a3ad" stroke="#8a4450" strokeWidth="1" />
        </>
      )}
    </svg>
  );
}

export function TonsilGrades(props: {
  sideLabel: string;
  value: TonsilGrade | null;
  disabled?: boolean;
  onChange: (grade: TonsilGrade) => void;
}) {
  return (
    <fieldset className="tonsil-col">
      <legend>{props.sideLabel}</legend>
      <div className="picker-row">
        {TONSIL_GRADES.map((item) => {
          const selected = props.value === item.grade;
          return (
            <button
              key={item.code}
              type="button"
              className={selected ? "picker-tile on" : "picker-tile"}
              disabled={props.disabled}
              aria-pressed={selected}
              aria-label={item.label}
              onClick={() => props.onChange(item.grade)}
            >
              {selected && <span className="tick" aria-hidden="true">✓</span>}
              <OropharynxIcon grade={item.grade} />
              <span className="name">T{item.grade}</span>
              <span className="cap">{item.caption}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
