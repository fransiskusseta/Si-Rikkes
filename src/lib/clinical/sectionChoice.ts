export type SectionChoice = "normal" | "abnormal" | "unset";

export function textChoice(text: string | null | undefined, normalText: string): SectionChoice {
  const value = text?.trim() ?? "";
  if (!value || value === normalText) return value === normalText ? "normal" : "unset";
  return "unset";
}

export function restoredSection(saved: string | null | undefined, fallback: SectionChoice): SectionChoice {
  if (saved === "normal" || saved === "abnormal") return saved;
  return fallback;
}
