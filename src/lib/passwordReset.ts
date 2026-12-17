/** Password reset that does not fight HashRouter. Tokens stay in the query string or are lifted out of the hash before the router reads it. */

export const PASSWORD_MIN_LENGTH = 8;
export const RESET_COOLDOWN_MS = 60_000;
export const RESET_SENT_MESSAGE = "Jika email terdaftar, tautan reset sudah dikirim. Periksa kotak masuk/spam.";
export const RESET_INVALID_MESSAGE = "Tautan reset tidak berlaku atau sudah kedaluwarsa. Minta tautan baru.";
export const RESET_SAVED_MESSAGE = "Password baru sudah disimpan. Silakan masuk.";
const COOLDOWN_KEY = "si-rikkes-reset-cooldown-until";

export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type RecoveryParse =
  | { kind: "none" }
  | { kind: "invalid" }
  | { kind: "token_hash"; tokenHash: string }
  | { kind: "code"; code: string }
  | { kind: "implicit"; accessToken: string; refreshToken: string };

export type RecoveryBoot = { status: "idle" | "ready" | "invalid" };

export interface RecoveryAuth {
  verifyOtp(args: { token_hash: string; type: "recovery" }): Promise<{ error: { message?: string } | null }>;
  exchangeCodeForSession(code: string): Promise<{ error: { message?: string } | null }>;
  setSession(session: { access_token: string; refresh_token: string }): Promise<{ error: { message?: string } | null }>;
}

export interface RecoveryLocation {
  href: string;
  replace(next: string): void;
}

let boot: RecoveryBoot = { status: "idle" };

export function recoveryBoot(): RecoveryBoot {
  return boot;
}

export function setRecoveryBoot(next: RecoveryBoot): void {
  boot = next;
}

export function recoveryPending(): boolean {
  return boot.status === "ready";
}

export function recoveryRedirectTo(origin: string): string {
  return `${origin.replace(/\/$/, "")}/?recovery=1`;
}

export function passwordProblem(password: string, confirm: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) return `Password minimal ${PASSWORD_MIN_LENGTH} karakter.`;
  if (password !== confirm) return "Password dan konfirmasi belum sama.";
  return null;
}

export function resetCooldownRemaining(now: number, storage: KeyValue): number {
  const until = Number(storage.getItem(COOLDOWN_KEY) || 0);
  if (!Number.isFinite(until)) return 0;
  return Math.max(0, until - now);
}

export function startResetCooldown(now: number, storage: KeyValue): void {
  storage.setItem(COOLDOWN_KEY, String(now + RESET_COOLDOWN_MS));
}

export function parseRecoveryLocation(href: string): RecoveryParse {
  const url = new URL(href);
  const search = url.searchParams;
  const hashIsRoute = url.hash.startsWith("#/");
  const hash = hashIsRoute ? new URLSearchParams() : new URLSearchParams(url.hash.replace(/^#/, ""));
  const errorCode = search.get("error_code") || hash.get("error_code");
  const error = search.get("error") || hash.get("error");
  const errorDescription = search.get("error_description") || hash.get("error_description");
  if (error || errorCode || errorDescription) return { kind: "invalid" };

  const tokenHash = search.get("token_hash");
  const type = search.get("type") || hash.get("type");
  if (tokenHash && type === "recovery") return { kind: "token_hash", tokenHash };

  const code = search.get("code");
  if (code) return { kind: "code", code };

  if (hash.get("type") === "recovery") {
    const accessToken = hash.get("access_token");
    const refreshToken = hash.get("refresh_token");
    if (accessToken && refreshToken) return { kind: "implicit", accessToken, refreshToken };
    return { kind: "invalid" };
  }
  return { kind: "none" };
}

export function recoveryLandingHref(href: string): string {
  const url = new URL(href);
  for (const key of ["code", "token_hash", "type", "recovery", "error", "error_code", "error_description"]) {
    url.searchParams.delete(key);
  }
  url.hash = "#/pulihkan";
  return url.toString();
}

export async function prepareRecovery(location: RecoveryLocation, auth: RecoveryAuth | null): Promise<RecoveryBoot> {
  const parsed = parseRecoveryLocation(location.href);
  if (parsed.kind === "none") return boot;
  const finish = (next: RecoveryBoot) => {
    boot = next;
    location.replace(recoveryLandingHref(location.href));
    return next;
  };
  if (parsed.kind === "invalid" || !auth) return finish({ status: "invalid" });
  const result = parsed.kind === "token_hash"
    ? await auth.verifyOtp({ token_hash: parsed.tokenHash, type: "recovery" })
    : parsed.kind === "code"
      ? await auth.exchangeCodeForSession(parsed.code)
      : await auth.setSession({ access_token: parsed.accessToken, refresh_token: parsed.refreshToken });
  return finish(result.error ? { status: "invalid" } : { status: "ready" });
}
