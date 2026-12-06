export type SectionChoice = "normal" | "abnormal" | "unset";

export function textChoice(text: string | null | undefined, normalText: string): SectionChoice {
  const value = text?.trim() ?? "";
  if (!value) return "unset";
  return value === normalText ? "normal" : "abnormal";
}

export function restoredSection(saved: string | null | undefined, fallback: SectionChoice): SectionChoice {
  if (saved === "normal" || saved === "abnormal") return saved;
  return fallback;
}
