import { useEffect, useRef, type ReactNode } from "react";

export function RequiredMark(props: { label: string; answered: boolean; children: ReactNode }) {
  return (
    <div className={props.answered ? "req" : "req need"}>
      <div className="req-label">
        <span>{props.label}</span>
        {!props.answered && <span className="wajib">Wajib</span>}
      </div>
      {props.children}
    </div>
  );
}

export function GapAlert(props: { gaps: string[] }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (props.gaps.length > 0) ref.current?.scrollIntoView({ block: "center" });
  }, [props.gaps]);
  if (props.gaps.length === 0) return null;
  return <p id="unanswered" ref={ref} role="alert">Masih kosong: {props.gaps.join(", ")}.</p>;
}

export function AnjuranLine(props: { text: string }) {
  if (!props.text) return null;
  return <p className="anjuran-line"><strong>Anjuran</strong> {props.text}</p>;
}
