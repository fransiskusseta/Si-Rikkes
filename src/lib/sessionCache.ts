export interface CachedMembership {
  role: string;
  stationCode: string | null;
}

export interface RosterStudent {
  id: string;
  fullName: string;
  participantNo: string;
  className: string;
  sex: string | null;
  birthDate: string | null;
  qrToken: string;
}

export interface CachedEvent {
  name: string;
  eventDate: string | null;
  membership: CachedMembership;
}

const events = new Map<string, CachedEvent>();
const rosters = new Map<string, RosterStudent[]>();
const rosterLoads = new Map<string, Promise<RosterStudent[]>>();
const knownExams = new Set<string>();

export function cachedEvent(eventId: string): CachedEvent | undefined {
  return events.get(eventId);
}

export function rememberEvent(eventId: string, value: CachedEvent): void {
  events.set(eventId, value);
}

export function cachedRoster(eventId: string): RosterStudent[] | undefined {
  return rosters.get(eventId);
}

export function rememberRoster(eventId: string, rows: RosterStudent[]): void {
  rosters.set(eventId, rows);
  rosterLoads.delete(eventId);
}

export function trackRosterLoad(eventId: string, load: Promise<RosterStudent[]>): Promise<RosterStudent[]> {
  const existing = rosters.get(eventId);
  if (existing) return Promise.resolve(existing);
  const pending = rosterLoads.get(eventId);
  if (pending) return pending;
  const tracked = load.then((rows) => {
    rosters.set(eventId, rows);
    rosterLoads.delete(eventId);
    return rows;
  });
  rosterLoads.set(eventId, tracked);
  return tracked;
}

export function rosterPromise(eventId: string): Promise<RosterStudent[] | undefined> {
  const ready = rosters.get(eventId);
  if (ready) return Promise.resolve(ready);
  return rosterLoads.get(eventId) ?? Promise.resolve(undefined);
}

export function findCachedStudent(eventId: string, query: string): RosterStudent | undefined {
  const rows = rosters.get(eventId);
  if (!rows) return undefined;
  const trimmed = query.trim();
  const hex = /^[0-9a-f]{32}$/i.test(trimmed);
  if (hex) return rows.find((row) => row.qrToken === trimmed.toLowerCase());
  return rows.find((row) => row.participantNo === trimmed);
}

export function studentById(eventId: string, participantId: string): RosterStudent | undefined {
  return rosters.get(eventId)?.find((row) => row.id === participantId);
}

export function examKey(eventId: string, participantId: string, station: string): string {
  return `${eventId}:${participantId}:${station}`;
}

export function examKnown(eventId: string, participantId: string, station: string): boolean {
  return knownExams.has(examKey(eventId, participantId, station));
}

export function rememberExam(eventId: string, participantId: string, station: string): void {
  knownExams.add(examKey(eventId, participantId, station));
}

export function clearSessionCache(): void {
  events.clear();
  rosters.clear();
  rosterLoads.clear();
  knownExams.clear();
}
