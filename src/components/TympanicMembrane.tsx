import { MEMBRANE_TILES, type MembraneCode } from "../lib/clinical/tapExam";

/** Original otoscopic schematic: canal circle, malleus handle, cone of light. */
export function MembraneIcon(props: { code: MembraneCode }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="26" fill="#f7f4ee" stroke="#5c6b74" strokeWidth="1.5" />
      <circle cx="32" cy="32" r="20" fill="#f3fbff" stroke="#9eb4c0" strokeWidth="1" />
      {props.code !== "serumen_sumbatan" && props.code !== "visualisasi_tidak_memungkinkan" && (
        <>
          <path d="M30 16 L26 40" fill="none" stroke="#c4a574" strokeWidth="2" strokeLinecap="round" />
          <path d="M28 34 L40 42 L30 40 Z" fill="#f6e7a8" opacity="0.9" />
        </>
      )}
      {props.code === "serumen" && <ellipse cx="42" cy="22" rx="8" ry="5" fill="#8a5a2b" opacity="0.85" />}
      {props.code === "serumen_sumbatan" && <circle cx="32" cy="32" r="18" fill="#7a4e24" />}
      {props.code === "kelainan_membran" && <ellipse cx="36" cy="38" rx="6" ry="4" fill="#1c2430" />}
      {props.code === "membran_sekret" && <path d="M16 40c8 4 24 4 32 0" fill="none" stroke="#7eb6c9" strokeWidth="3" />}
      {props.code === "visualisasi_tidak_memungkinkan" && <circle cx="32" cy="32" r="18" fill="#c5ced4" opacity="0.85" />}
      {props.code === null && <circle cx="32" cy="32" r="20" fill="none" />}
    </svg>
  );
}

export function TympanicPicker(props: {
  sideLabel: string;
  selected: string[];
  normal: boolean;
  disabled?: boolean;
  onNormal: () => void;
  onToggle: (code: string) => void;
}) {
  return (
    <fieldset className="membrane-col">
      <legend>{props.sideLabel}</legend>
      <div className="picker-row membrane">
        {MEMBRANE_TILES.map((item) => {
          const on = item.code == null ? props.normal : props.selected.includes(item.code);
          return (
            <button
              key={item.label}
              type="button"
              className={on ? "picker-tile on" : "picker-tile"}
              disabled={props.disabled}
              aria-pressed={on}
              aria-label={item.code == null ? "Membran utuh" : item.label}
              onClick={() => item.code == null ? props.onNormal() : props.onToggle(item.code)}
            >
              {on && <span className="tick" aria-hidden="true">✓</span>}
              <MembraneIcon code={item.code} />
              <span className="name">{item.label}</span>
              <span className="cap">{item.caption}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
