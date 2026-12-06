import { TONSIL_GRADES, type TonsilGrade } from "../lib/clinical/tapExam";

/** Original schematic of the oropharynx. Tonsil width grows with the Brodsky-style grade. */
export function OropharynxIcon(props: { grade: TonsilGrade }) {
  const width = [4, 8, 12, 16, 21][props.grade];
  const height = [8, 12, 16, 20, 24][props.grade];
  const inset = 18 - width / 2;
  return (
    <svg viewBox="0 0 80 56" width="76" height="52" aria-hidden="true">
      <path d="M10 10c8-8 52-8 60 0 6 14 2 28-8 36-12 8-32 8-44 0C8 38 4 24 10 10z" fill="#f3d2c4" stroke="#6b433c" strokeWidth="1.5" />
      <path d="M40 14c2 6 2 12 0 18" fill="none" stroke="#a85b68" strokeWidth="3" strokeLinecap="round" />
      <ellipse cx={22 + inset / 8} cy="32" rx={width / 2} ry={height / 2} fill="#e09aa4" stroke="#8a4450" />
      <ellipse cx={58 - inset / 8} cy="32" rx={width / 2} ry={height / 2} fill="#e09aa4" stroke="#8a4450" />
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
      {TONSIL_GRADES.map((item) => (
        <button
          key={item.code}
          type="button"
          className={props.value === item.grade ? "grade on" : "grade"}
          disabled={props.disabled}
          aria-pressed={props.value === item.grade}
          onClick={() => props.onChange(item.grade)}
        >
          <OropharynxIcon grade={item.grade} />
          <span>{item.label}</span>
        </button>
      ))}
    </fieldset>
  );
}
