import type { DentalFinding, FindingCode, LocationType } from "./clinical/odontogram";

export interface FindingDraft {
  code: FindingCode;
  location: LocationType;
  fdi?: number | null;
  sextant?: string | null;
  site?: string | null;
  fillingHasCaries?: boolean | null;
  hygiene?: DentalFinding["hygiene"];
  malocclusion?: DentalFinding["malocclusion"];
  lesion?: DentalFinding["lesion"];
  detail?: string | null;
}

export type DentalOp =
  | { kind: "add"; localId: string; mutationId: string; finding: FindingDraft }
  | { kind: "delete"; localId: string; mutationId: string; serverId: string | null; code: string; fdi: number | null; sextant: string | null; fillingHasCaries: boolean | null }
  | { kind: "presence"; mutationId: string; fdi: number; presence: string }
  | { kind: "hygiene"; mutationId: string; hygiene: string }
  | { kind: "protocol"; mutationId: string; complete: boolean }
  | { kind: "explicit"; mutationId: string; fdis: number[] };

export function isLocalFindingId(id: string): boolean {
  return id.startsWith("local:");
}

function sameTick(finding: DentalFinding, draft: FindingDraft): boolean {
  return finding.code === draft.code
    && (finding.fdi ?? null) === (draft.fdi ?? null)
    && (draft.fillingHasCaries == null || finding.fillingHasCaries === draft.fillingHasCaries);
}

function withoutFinding(
  findings: DentalFinding[],
  queue: DentalOp[],
  inflight: DentalOp | null,
  existing: DentalFinding,
  mutationId: string,
): { findings: DentalFinding[]; queue: DentalOp[] } {
  const nextFindings = findings.filter((finding) => finding.id !== existing.id);
  const pendingAdd = queue.findIndex((op) => op.kind === "add" && op.localId === existing.id);
  if (pendingAdd >= 0 && !(inflight?.kind === "add" && inflight.localId === existing.id)) {
    return { findings: nextFindings, queue: queue.filter((_, index) => index !== pendingAdd) };
  }
  return {
    findings: nextFindings,
    queue: [...queue, {
      kind: "delete",
      localId: existing.id,
      mutationId,
      serverId: isLocalFindingId(existing.id) ? null : existing.id,
      code: existing.code,
      fdi: existing.fdi ?? null,
      sextant: existing.sextant ?? null,
      fillingHasCaries: existing.fillingHasCaries ?? null,
    }],
  };
}

/** Reflect a checklist tick immediately, and keep a serial save list that does not drop a later tick. */
export function queueChecklistToggle(
  findings: DentalFinding[],
  queue: DentalOp[],
  inflight: DentalOp | null,
  draft: FindingDraft,
  ids: { localId: string; mutationId: string },
): { findings: DentalFinding[]; queue: DentalOp[] } {
  const existing = findings.find((finding) => sameTick(finding, draft));
  if (!existing) {
    const row: DentalFinding = {
      id: ids.localId,
      code: draft.code,
      location: draft.location,
      fdi: draft.fdi ?? null,
      sextant: draft.sextant ?? null,
      site: draft.site ?? null,
      fillingHasCaries: draft.fillingHasCaries ?? null,
      hygiene: draft.hygiene ?? null,
      malocclusion: draft.malocclusion ?? null,
      lesion: draft.lesion ?? null,
      detail: draft.detail ?? null,
    };
    return {
      findings: [...findings, row],
      queue: [...queue, { kind: "add", localId: ids.localId, mutationId: ids.mutationId, finding: draft }],
    };
  }
  return withoutFinding(findings, queue, inflight, existing, ids.mutationId);
}

export function queueFindingDelete(
  findings: DentalFinding[],
  queue: DentalOp[],
  inflight: DentalOp | null,
  id: string,
  mutationId: string,
): { findings: DentalFinding[]; queue: DentalOp[] } {
  const existing = findings.find((finding) => finding.id === id);
  if (!existing) return { findings, queue };
  return withoutFinding(findings, queue, inflight, existing, mutationId);
}
