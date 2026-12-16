import { useEffect, useRef } from "react";
import { forgetRememberedUser } from "./perf";
import { clearSessionCache } from "./sessionCache";

/**
 * Data calls wait for INITIAL_SESSION.
 * getSession() can already see a stored token while the client would still
 * send the anon key. That is what made ensure_examination return 42501 on reload.
 */
export interface GateSession {
  access_token: string;
}

export interface SessionGate {
  initial: Promise<GateSession | null>;
  latched: () => string | null;
  drop: () => void;
  unsubscribe: () => void;
}

interface AuthSource {
  onAuthStateChange: (callback: (event: string, session: GateSession | null) => void) => {
    data: { subscription: { unsubscribe: () => void } };
  };
}

const SESSION_EVENTS = new Set(["INITIAL_SESSION", "SIGNED_IN", "SIGNED_OUT", "TOKEN_REFRESHED", "USER_UPDATED"]);

export function createSessionGate(auth: AuthSource): SessionGate {
  let resolveInitial: (session: GateSession | null) => void = () => {};
  const initial = new Promise<GateSession | null>((resolve) => {
    resolveInitial = resolve;
  });
  let opened = false;
  let token: string | null = null;
  const { data } = auth.onAuthStateChange((event, session) => {
    if (SESSION_EVENTS.has(event)) token = session?.access_token ?? null;
    if (event === "SIGNED_OUT") noteSignedOut();
    if (!opened && event === "INITIAL_SESSION") {
      opened = true;
      resolveInitial(session);
    }
  });
  return {
    initial,
    latched: () => token,
    drop: () => {
      token = null;
    },
    unsubscribe: () => data.subscription.unsubscribe(),
  };
}

let installed: SessionGate | null = null;

export function installSessionGate(auth: AuthSource): SessionGate {
  if (!installed) installed = createSessionGate(auth);
  return installed;
}

export function installedGate(): SessionGate | null {
  return installed;
}

export async function accessTokenForData(
  gate: Pick<SessionGate, "initial" | "latched">,
  read: () => Promise<string | null>,
): Promise<string | null> {
  await Promise.race([
    gate.initial,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 8_000)),
  ]);
  const latched = gate.latched();
  if (latched) return latched;
  return (await read()) || null;
}

/** Run a data call only after the gate has a user token. Used by the exam page. */
export async function whenAccessToken(
  gate: Pick<SessionGate, "initial" | "latched">,
  read: () => Promise<string | null>,
  run: (token: string) => Promise<void>,
): Promise<"sent" | "blocked"> {
  const token = await accessTokenForData(gate, read);
  if (!token) return "blocked";
  await run(token);
  return "sent";
}

export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const RETURN_PATH = "si-rikkes.return-path";
const RETURN_TICKET = "si-rikkes.return-ticket";

export function browserStorage(): KeyValue | null {
  try {
    if (typeof sessionStorage === "undefined") return null;
    return sessionStorage;
  } catch {
    return null;
  }
}

export function safeNext(value: string | null | undefined): string | null {
  if (!value) return null;
  let path = value;
  try {
    path = decodeURIComponent(value);
  } catch {
    return null;
  }
  if (!path.startsWith("/kegiatan") || path.startsWith("//") || path.includes("\\") || path.includes("://") || path.includes("#") || path.includes("..")) {
    return null;
  }
  return path;
}

let blockReturn = false;
let pendingReturn: { path: string; ticket: string } | null = null;
let epoch = 0;
const signOutListeners = new Set<() => void>();

export function viewEpoch(): number {
  return epoch;
}

export function subscribeSignOut(listener: () => void): () => void {
  signOutListeners.add(listener);
  return () => signOutListeners.delete(listener);
}

export function clearStoredReturn(storage: KeyValue | null = browserStorage()): void {
  pendingReturn = null;
  storage?.removeItem(RETURN_PATH);
  storage?.removeItem(RETURN_TICKET);
}

/** Drop the previous user's screen and any saved return path. */
export function noteSignedOut(storage: KeyValue | null = browserStorage()): void {
  epoch += 1;
  clearStoredReturn(storage);
  clearSessionCache();
  for (const listener of signOutListeners) listener();
}

/** Explicit Keluar. The redirect that follows must not keep the previous form. */
export function beginLogout(storage: KeyValue | null = browserStorage()): void {
  blockReturn = true;
  noteSignedOut(storage);
  forgetRememberedUser();
  installedGate()?.drop();
}

/** Clear the local session before leaving, so the login page cannot reuse it. */
export async function leaveImmediately(navigate: (to: string) => void, signOut: () => Promise<unknown>, storage: KeyValue | null = browserStorage()): Promise<void> {
  beginLogout(storage);
  await signOut();
  beginLogout(storage);
  navigate("/masuk");
}

export function endLogoutRedirect(): void {
  blockReturn = false;
}

export function loginPath(nextPath: string, storage: KeyValue | null = browserStorage()): string {
  if (blockReturn) return "/masuk";
  const next = safeNext(nextPath);
  if (!next || !storage) return "/masuk";
  if (!pendingReturn || pendingReturn.path !== next) {
    pendingReturn = { path: next, ticket: crypto.randomUUID() };
  }
  storage.setItem(RETURN_PATH, next);
  storage.setItem(RETURN_TICKET, pendingReturn.ticket);
  return `/masuk?next=${encodeURIComponent(next)}&ticket=${encodeURIComponent(pendingReturn.ticket)}`;
}

/** Honour next only when this tab's redirect stored the same path and ticket. */
export function consumeReturn(nextParam: string | null, ticketParam: string | null, storage: KeyValue | null): string | null {
  if (!storage) return null;
  const storedPath = storage.getItem(RETURN_PATH);
  const storedTicket = storage.getItem(RETURN_TICKET);
  clearStoredReturn(storage);
  if (!ticketParam || !storedTicket || ticketParam !== storedTicket) return null;
  const next = safeNext(nextParam);
  if (!next || next !== storedPath) return null;
  return next;
}

export function parseExamPath(path: string): { eventId: string; station: string } | null {
  const safe = safeNext(path);
  if (!safe) return null;
  const match = /^\/kegiatan\/([^/]+)\/p\/[^/]+\/(umum|gigi|tht|mata)$/.exec(safe);
  if (!match) return null;
  return { eventId: match[1], station: match[2] };
}

export function postLoginDestination(next: string | null, membership: { role: string; stationCode: string | null } | null): string {
  if (!next) return "/kegiatan";
  const form = parseExamPath(next);
  if (!form) return next;
  if (membership?.role === "petugas" && membership.stationCode !== form.station) {
    return `/kegiatan/${form.eventId}/cari`;
  }
  if (!membership) return `/kegiatan/${form.eventId}/cari`;
  return next;
}

export function examEntryTarget(role: string, stationCode: string | null, eventId: string, routeStation: string): string | null {
  if (role === "petugas" && stationCode !== routeStation) return `/kegiatan/${eventId}/cari`;
  return null;
}

export function useClearOnSignOut(clear: () => void): void {
  const clearRef = useRef(clear);
  clearRef.current = clear;
  useEffect(() => subscribeSignOut(() => clearRef.current()), []);
}

export type AuthGateState =
  | { status: "loading" }
  | { status: "anonymous"; loginTo: string }
  | { status: "ready" };

export function authGate(
  session: { access_token?: string } | null | undefined,
  nextPath: string,
  storage: KeyValue | null = browserStorage(),
): AuthGateState {
  if (typeof session === "undefined") return { status: "loading" };
  if (!session?.access_token) return { status: "anonymous", loginTo: loginPath(nextPath, storage) };
  return { status: "ready" };
}

export function isSessionFailure(error: { message?: string; code?: string; status?: number } | null | undefined): boolean {
  if (!error) return false;
  const message = (error.message ?? "").toLowerCase();
  const code = error.code ?? "";
  if (error.status === 401 || code === "401" || code === "PGRST301" || code === "PGRST302") return true;
  if (message.includes("session_missing") || message.includes("unauthenticated")) return true;
  if (message.includes("permission denied for function")) return true;
  if (message.includes("jwt") && (message.includes("expired") || message.includes("invalid"))) return true;
  return false;
}
