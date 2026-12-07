export interface BootstrapStudent {
  id: string;
  participant_no: string;
  full_name: string;
  class_name: string;
  sex: string | null;
  birth_date: string | null;
}

export interface EventBootstrap {
  event: { name: string; event_date: string | null; location?: string | null; status?: string };
  membership: { role: string; station_code: string | null };
  roster: BootstrapStudent[];
  dashboard: {
    registered: number;
    complete_all: number;
    ready_to_print: number;
    verified_all?: number;
    incomplete: number;
    by_station: { code: string; selesai: number; dalam_proses: number; tidak_dilakukan: number; belum: number; disahkan?: number }[];
    by_class: { name: string; registered: number; complete: number }[];
    by_group: { code: string; registered: number; complete: number }[];
    findings: { station: string; code: string; numerator: number; denominator: number }[];
    dental_index: {
      lengkap: number;
      parsial: number;
      mean_dmft: number | null;
      mean_dmft_permanent: number | null;
      n_dmft?: number;
      n_dmft_permanent?: number;
    };
  };
  incomplete: { participant_no: string; full_name: string; class_name: string; missing_stations: string[] }[];
  awaiting_verification?: { participant_id: string; participant_no: string; full_name: string; class_name: string; station: string }[];
}

const memory = new Map<string, EventBootstrap>();
const listeners = new Set<() => void>();

function tabStore(): Storage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

function storageKey(eventId: string): string {
  return `si-rikkes-bootstrap:${eventId}`;
}

export function readBootstrap(eventId: string): EventBootstrap | null {
  const cached = memory.get(eventId);
  if (cached) return cached;
  const raw = tabStore()?.getItem(storageKey(eventId));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as EventBootstrap;
    if (!parsed?.event?.name || !parsed.membership?.role || !Array.isArray(parsed.roster)) return null;
    memory.set(eventId, parsed);
    return parsed;
  } catch {
    return null;
  }
}

export function republishBootstrap(): void {
  for (const listener of listeners) listener();
}

export function invalidateBootstrap(eventId: string): void {
  memory.delete(eventId);
  try {
    tabStore()?.removeItem(storageKey(eventId));
  } catch {
    // The tab cache can reject a delete. The in-memory copy is already gone.
  }
  for (const listener of listeners) listener();
}

export function writeBootstrap(eventId: string, value: EventBootstrap): void {
  memory.set(eventId, value);
  try {
    tabStore()?.setItem(storageKey(eventId), JSON.stringify(value));
  } catch {
    // The tab cache can reject a write. This page still uses the in-memory copy.
  }
  for (const listener of listeners) listener();
}

export function subscribeBootstrap(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const refreshRequests = new Set<() => void>();

/** Ask the event shell to load the bootstrap again. One listener, one request. */
export function requestBootstrapRefresh(): void {
  for (const listener of refreshRequests) listener();
}

export function subscribeBootstrapRefresh(listener: () => void): () => void {
  refreshRequests.add(listener);
  return () => refreshRequests.delete(listener);
}

export function cachedEvent(eventId: string): { name: string; eventDate: string | null; membership: { role: string; stationCode: string | null } } | undefined {
  const boot = readBootstrap(eventId);
  if (!boot) return undefined;
  return {
    name: boot.event.name,
    eventDate: boot.event.event_date ?? null,
    membership: { role: boot.membership.role, stationCode: boot.membership.station_code ?? null },
  };
}

export function studentById(eventId: string, participantId: string): { id: string; fullName: string; participantNo: string; className: string; sex: string | null; birthDate: string | null } | undefined {
  const row = readBootstrap(eventId)?.roster.find((item) => item.id === participantId);
  if (!row) return undefined;
  return {
    id: row.id,
    fullName: row.full_name,
    participantNo: row.participant_no,
    className: row.class_name,
    sex: row.sex,
    birthDate: row.birth_date,
  };
}

export function findCachedStudent(eventId: string, query: string): ReturnType<typeof studentById> {
  const trimmed = query.trim();
  if (/^[0-9a-f]{32}$/i.test(trimmed)) return undefined;
  const row = readBootstrap(eventId)?.roster.find((item) => item.participant_no === trimmed);
  return row ? studentById(eventId, row.id) : undefined;
}

export function rosterReady(eventId: string): boolean {
  return readBootstrap(eventId) != null;
}

export function clearSessionCache(): void {
  memory.clear();
  const store = tabStore();
  if (!store) return;
  const names: string[] = [];
  for (let index = 0; index < store.length; index += 1) {
    const name = store.key(index);
    if (name?.startsWith("si-rikkes-bootstrap:")) names.push(name);
  }
  for (const name of names) store.removeItem(name);
}
