import { answerNextUserLookup, perfOn } from "./perf";
import { supabase } from "./supabase";

/**
 * The previous `[perf] POST /auth/v1/token` line timed `fetch()` only.
 * In the browser that duration includes time the request sat queued
 * (`requestStart - startTime`) before GoTrue saw it, so a 1.4 s origin
 * call can print as 11 s. It does not include the auth lock: that runs
 * inside supabase-js before `fetch` and was invisible.
 * This posts the password grant directly, so it does not wait on getSession,
 * then records the queued time and the separate session-settle call.
 */
export const LOGIN_FAILED = "Nama pengguna atau kata sandi salah";

/** An address goes through as typed. A username uses the email resolve_login returned. */
export function loginTarget(identifier: string, resolvedEmail: string | null): string | null {
  const value = identifier.trim();
  if (value.includes("@")) return value;
  if (!resolvedEmail || !resolvedEmail.includes("@")) return null;
  return resolvedEmail;
}

export async function signInWithPassword(identifier: string, password: string): Promise<string | null> {
  const base = import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, "");
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!base || !key || !supabase) return "Supabase belum dikonfigurasi.";
  const typed = identifier.trim();
  let email = typed;
  if (!typed.includes("@")) {
    const { data, error } = await supabase.rpc("resolve_login", { p_username: typed.toLowerCase() });
    email = loginTarget(typed, error ? null : typeof data === "string" ? data : null) ?? "";
    if (!email) return LOGIN_FAILED;
  }
  const endpoint = `${base}/auth/v1/token?grant_type=password`;
  const started = performance.now();
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email, password }),
    });
  } catch {
    return "Masuk gagal. Periksa koneksi, lalu coba lagi.";
  }
  logTokenTiming(endpoint, performance.now() - started);
  const body = await response.json().catch(() => null) as { access_token?: string; refresh_token?: string; user?: unknown } | null;
  if (!response.ok || !body?.access_token || !body.refresh_token) {
    return LOGIN_FAILED;
  }
  if (body.user) answerNextUserLookup(body.user);
  const settleStarted = performance.now();
  const { error } = await supabase.auth.setSession({
    access_token: body.access_token,
    refresh_token: body.refresh_token,
  });
  if (perfOn()) console.info(`[perf] auth session settle ${Math.round(performance.now() - settleStarted)}ms`);
  if (error) return LOGIN_FAILED;
  return null;
}

function logTokenTiming(endpoint: string, elapsedMs: number): void {
  if (!perfOn() || typeof performance === "undefined") return;
  const entry = performance.getEntriesByName(endpoint).at(-1) as PerformanceResourceTiming | undefined;
  if (!entry || entry.requestStart === 0) {
    console.info(`[perf] auth token http ${Math.round(elapsedMs)}ms`);
    return;
  }
  const queued = Math.round(entry.requestStart - entry.startTime);
  const ttfb = Math.round(entry.responseStart - entry.requestStart);
  console.info(`[perf] auth token http ${Math.round(elapsedMs)}ms queued ${queued}ms ttfb ${ttfb}ms`);
}
