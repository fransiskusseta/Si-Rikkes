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
    if (!opened && event === "INITIAL_SESSION") {
      opened = true;
      resolveInitial(session);
    }
  });
  return {
    initial,
    latched: () => token,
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
  await gate.initial;
  const fromClient = await read();
  return fromClient || gate.latched();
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

export function safeNext(value: string | null | undefined): string | null {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\") || value.includes("://")) return null;
  return value;
}

export function loginPath(nextPath: string): string {
  const next = safeNext(nextPath);
  if (!next || next === "/masuk" || next.startsWith("/masuk?")) return "/masuk";
  return `/masuk?next=${encodeURIComponent(next)}`;
}

export type AuthGateState =
  | { status: "loading" }
  | { status: "anonymous"; loginTo: string }
  | { status: "ready" };

export function authGate(session: { access_token?: string } | null | undefined, nextPath: string): AuthGateState {
  if (typeof session === "undefined") return { status: "loading" };
  if (!session?.access_token) return { status: "anonymous", loginTo: loginPath(nextPath) };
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
