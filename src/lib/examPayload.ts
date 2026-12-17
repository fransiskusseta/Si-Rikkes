import type { DentalFinding } from "./clinical/odontogram";

export interface ExamPayload {
  id: string;
  version: number;
  status: string;
  outcome: string;
  recommendation: string | null;
  anjuran_text: string | null;
  normal_explicit: boolean;
  verified_at: string | null;
  not_done_reason: string | null;
  general: {
    weight_kg: number | null;
    height_cm: number | null;
    bmi: number | null;
    bmi_z: number | null;
    nutrition_label: string | null;
    nutrition_reason: string | null;
    complaint: string | null;
    physical_findings: string | null;
    other_findings: string | null;
    section_choices: Record<string, string> | null;
  } | null;
  teeth: { fdi: number; presence: string }[];
  findings: DentalFinding[];
  meta: {
    explicit_normal_recorded: boolean;
    protocol_complete: boolean;
    index_status: string;
    dmft_total: number | null;
    perm_total: number | null;
    index_note: string | null;
    section_choices: Record<string, string> | null;
  } | null;
  ent: {
    hearing_performed: boolean;
    hearing_method: string | null;
    hearing_right: string | null;
    hearing_left: string | null;
    hearing_impression: string;
    notes: string | null;
    section_choices: Record<string, string> | null;
  } | null;
  entFindings: { id: string; code: string; side: string; detail: string | null }[];
  eye: {
    method: string | null;
    distance_m: number | null;
    correction: string | null;
    visus_od: string | null;
    visus_os: string | null;
    notes: string | null;
    section_choices: Record<string, string> | null;
  } | null;
  eyeFindings: { id: string; code: string; side: string; detail: string | null }[];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? value as Record<string, unknown> : null;
}

function asList(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter((item) => item && typeof item === "object") as Record<string, unknown>[] : [];
}

export function examFromPayload(raw: Record<string, unknown>): ExamPayload {
  const general = asRecord(raw.general);
  const meta = asRecord(raw.meta);
  const ent = asRecord(raw.ent);
  const eye = asRecord(raw.eye);
  return {
    id: String(raw.id),
    version: Number(raw.version),
    status: String(raw.status),
    outcome: String(raw.outcome),
    recommendation: (raw.recommendation as string | null) ?? null,
    anjuran_text: (raw.anjuran_text as string | null) ?? null,
    normal_explicit: Boolean(raw.normal_explicit),
    verified_at: (raw.verified_at as string | null) ?? null,
    not_done_reason: (raw.not_done_reason as string | null) ?? null,
    general: general ? {
      weight_kg: general.weight_kg as number | null,
      height_cm: general.height_cm as number | null,
      bmi: general.bmi as number | null,
      bmi_z: general.bmi_z as number | null,
      nutrition_label: general.nutrition_label as string | null,
      nutrition_reason: general.nutrition_reason as string | null,
      complaint: general.complaint as string | null,
      physical_findings: general.physical_findings as string | null,
      other_findings: general.other_findings as string | null,
      section_choices: (general.section_choices as Record<string, string> | null) ?? null,
    } : null,
    teeth: asList(raw.teeth).map((tooth) => ({ fdi: Number(tooth.fdi), presence: String(tooth.presence) })),
    findings: asList(raw.dental_findings).map((finding) => ({
      id: String(finding.id),
      code: finding.finding_code as DentalFinding["code"],
      location: finding.location_type as DentalFinding["location"],
      fdi: finding.fdi as number | null,
      sextant: finding.sextant as string | null,
      site: finding.anatomical_site as string | null,
      fillingHasCaries: finding.filling_has_caries as boolean | null,
      hygiene: finding.hygiene as DentalFinding["hygiene"],
      malocclusion: finding.malocclusion as DentalFinding["malocclusion"],
      lesion: finding.lesion as DentalFinding["lesion"],
      detail: finding.detail as string | null,
    })),
    meta: meta ? {
      explicit_normal_recorded: Boolean(meta.explicit_normal_recorded),
      protocol_complete: Boolean(meta.protocol_complete),
      index_status: String(meta.index_status),
      dmft_total: meta.dmft_total as number | null,
      perm_total: meta.perm_total as number | null,
      index_note: meta.index_note as string | null,
      section_choices: (meta.section_choices as Record<string, string> | null) ?? null,
    } : null,
    ent: ent ? {
      hearing_performed: Boolean(ent.hearing_performed),
      hearing_method: (ent.hearing_method as string | null) ?? null,
      hearing_right: (ent.hearing_right as string | null) ?? null,
      hearing_left: (ent.hearing_left as string | null) ?? null,
      hearing_impression: String(ent.hearing_impression ?? "tidak_dilakukan"),
      notes: (ent.notes as string | null) ?? null,
      section_choices: (ent.section_choices as Record<string, string> | null) ?? null,
    } : null,
    entFindings: asList(raw.ent_findings).map((finding) => ({
      id: String(finding.id),
      code: String(finding.code),
      side: String(finding.side),
      detail: (finding.detail as string | null) ?? null,
    })),
    eye: eye ? {
      method: (eye.method as string | null) ?? null,
      distance_m: (eye.distance_m as number | null) ?? null,
      correction: (eye.correction as string | null) ?? null,
      visus_od: (eye.visus_od as string | null) ?? null,
      visus_os: (eye.visus_os as string | null) ?? null,
      notes: (eye.notes as string | null) ?? null,
      section_choices: (eye.section_choices as Record<string, string> | null) ?? null,
    } : null,
    eyeFindings: asList(raw.eye_findings).map((finding) => ({
      id: String(finding.id),
      code: String(finding.code),
      side: String(finding.side),
      detail: (finding.detail as string | null) ?? null,
    })),
  };
}
