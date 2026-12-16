/** Admin account actions. No service-role key and no password is stored here. */

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_BYTES = 72;
export const STAFF_ROLES = ["admin", "registrasi", "petugas", "verifikator", "koordinator", "petugas_cetak"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const MSG = {
  session: "Sesi berakhir, silakan masuk lagi.",
  forbidden: "Hanya admin kegiatan yang dapat mengelola akun.",
  email: "Masukkan email yang valid.",
  username: "Nama pengguna 3–32 karakter: huruf kecil, angka, titik, garis bawah, atau strip.",
  usernameTaken: "Nama pengguna sudah terdaftar.",
  duplicate: "Email sudah terdaftar.",
  passwordShort: "Password minimal 8 karakter.",
  passwordLong: "Password terlalu panjang. Maksimal 72 byte.",
  stationRequired: "Pos wajib untuk peran petugas.",
  stationForbidden: "Pos hanya diisi untuk peran petugas.",
  stationUnknown: "Pos tidak dikenal pada kegiatan ini.",
  notFound: "Akun tidak ditemukan pada kegiatan ini.",
  selfRole: "Anda tidak dapat mengubah peran Anda sendiri.",
  savedPassword: "Password baru tersimpan.",
  savedAccount: "Akun baru tersimpan.",
  savedRole: "Peran tersimpan.",
  rolledBack: "Akun tidak jadi disimpan. Coba lagi.",
  rollbackFailed: "Peran gagal disimpan, dan penghapusan akun auth juga gagal.",
  auditFailed: "Perubahan tersimpan, tetapi catatan audit gagal.",
  rate: "Terlalu banyak percobaan. Tunggu sebentar, lalu coba lagi.",
  badRequest: "Data akun tidak lengkap.",
} as const;

export interface AccountRow {
  user_id: string;
  full_name: string;
  username?: string;
  email: string;
  role: StaffRole;
  station_code: string | null;
  status: string;
}

export interface AdminDeps {
  callerId(jwt: string): Promise<string | null>;
  callerRole(userId: string, eventId: string): Promise<string | null>;
  listAccounts(eventId: string): Promise<AccountRow[]>;
  emailTaken(email: string): Promise<boolean>;
  usernameTaken(username: string): Promise<boolean>;
  createAuthUser(email: string, password: string): Promise<{ id: string } | { error: "duplicate" | "rate" | "other" }>;
  deleteAuthUser(userId: string): Promise<{ error: string | null }>;
  insertStaff(input: { eventId: string; userId: string; fullName: string; username: string | null; role: StaffRole; stationCode: string | null }): Promise<{ error: "duplicate" | "bad_station" | "db" | null }>;
  updateRole(input: { eventId: string; userId: string; role: StaffRole; stationCode: string | null }): Promise<{ error: "not_found" | "bad_station" | "db" | null; account?: AccountRow }>;
  targetIsStaff(eventId: string, userId: string): Promise<boolean>;
  setPassword(userId: string, password: string): Promise<{ error: "rate" | "other" | null }>;
  revokeSessions(userId: string): Promise<void>;
  audit(row: { actorId: string; eventId: string; action: "create_user" | "set_password" | "update_role"; targetId: string }): Promise<void>;
}

export function passwordIssue(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) return MSG.passwordShort;
  if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) return MSG.passwordLong;
  return null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const USERNAME = /^[a-z0-9._-]{3,32}$/;
export function internalEmail(username: string): string {
  return `${username}@si-rikkes.local`;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function randomPassword(length = 16, random: (size: number) => Uint8Array = (size) => crypto.getRandomValues(new Uint8Array(size))): string {
  if (length < 8) throw new Error("password too short");
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const digits = "23456789";
  const symbols = "!@#$%";
  const all = lower + upper + digits + symbols;
  const draw = (alphabet: string, byte: number) => alphabet[byte % alphabet.length] ?? alphabet[0];
  const bytes = random(length);
  const chars = [draw(lower, bytes[0] ?? 0), draw(upper, bytes[1] ?? 0), draw(digits, bytes[2] ?? 0), draw(symbols, bytes[3] ?? 0)];
  for (let index = 4; index < length; index += 1) chars.push(draw(all, bytes[index] ?? 0));
  const mix = random(length);
  for (let index = chars.length - 1; index > 0; index -= 1) {
    const swap = (mix[index] ?? 0) % (index + 1);
    const current = chars[index] ?? "";
    chars[index] = chars[swap] ?? "";
    chars[swap] = current;
  }
  return chars.join("");
}

function isRole(value: string): value is StaffRole {
  return (STAFF_ROLES as readonly string[]).includes(value);
}

function json(status: number, body: Record<string, unknown>) {
  return { status, body };
}

async function requireAdmin(jwt: string | null, eventId: string, deps: AdminDeps) {
  if (!jwt) return { error: json(401, { ok: false, error: MSG.session }) };
  const callerId = await deps.callerId(jwt);
  if (!callerId) return { error: json(401, { ok: false, error: MSG.session }) };
  const role = await deps.callerRole(callerId, eventId);
  if (role !== "admin") return { error: json(403, { ok: false, error: MSG.forbidden }) };
  return { callerId };
}

export async function handleAdminUsers(jwt: string | null, raw: unknown, deps: AdminDeps): Promise<{ status: number; body: Record<string, unknown> }> {
  const body = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const op = body.op;
  const eventId = typeof body.event_id === "string" ? body.event_id : "";
  if (!UUID.test(eventId) || (op !== "list" && op !== "create_user" && op !== "set_password" && op !== "update_role")) {
    return json(400, { ok: false, error: MSG.badRequest });
  }
  const gate = await requireAdmin(jwt, eventId, deps);
  if ("error" in gate && gate.error) return gate.error;
  const callerId = gate.callerId;
  if (!callerId) return json(401, { ok: false, error: MSG.session });

  if (op === "list") {
    const accounts = await deps.listAccounts(eventId);
    return json(200, { ok: true, accounts });
  }

  if (op === "create_user") {
    const fullName = typeof body.full_name === "string" ? body.full_name.trim() : "";
    const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
    let email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const role = typeof body.role === "string" ? body.role : "";
    const station = typeof body.station_code === "string" ? body.station_code : null;
    const password = typeof body.password === "string" ? body.password : "";
    if (fullName.length < 2 || !isRole(role)) return json(400, { ok: false, error: MSG.badRequest });
    if (username && !USERNAME.test(username)) return json(400, { ok: false, error: MSG.username });
    if (!email && username) email = internalEmail(username);
    if (!EMAIL.test(email)) return json(400, { ok: false, error: MSG.email });
    if (role === "petugas" && !station) return json(400, { ok: false, error: MSG.stationRequired });
    if (role !== "petugas" && station) return json(400, { ok: false, error: MSG.stationForbidden });
    const issue = passwordIssue(password);
    if (issue) return json(400, { ok: false, error: issue });
    if (username && await deps.usernameTaken(username)) return json(409, { ok: false, error: MSG.usernameTaken });
    if (await deps.emailTaken(email)) return json(409, { ok: false, error: MSG.duplicate });
    const created = await deps.createAuthUser(email, password);
    if ("error" in created) {
      if (created.error === "duplicate") return json(409, { ok: false, error: MSG.duplicate });
      if (created.error === "rate") return json(429, { ok: false, error: MSG.rate });
      return json(500, { ok: false, error: MSG.rolledBack });
    }
    const inserted = await deps.insertStaff({ eventId, userId: created.id, fullName, username: username || null, role, stationCode: station });
    if (inserted.error) {
      const removed = await deps.deleteAuthUser(created.id);
      if (removed.error) return json(500, { ok: false, error: `${MSG.rollbackFailed} ${removed.error}` });
      if (inserted.error === "duplicate") return json(409, { ok: false, error: MSG.duplicate });
      if (inserted.error === "bad_station") return json(400, { ok: false, error: MSG.stationUnknown });
      return json(500, { ok: false, error: MSG.rolledBack });
    }
    const account: AccountRow = { user_id: created.id, full_name: fullName, username: username || undefined, email, role, station_code: station, status: "active" };
    try {
      await deps.audit({ actorId: callerId, eventId, action: "create_user", targetId: created.id });
    } catch {
      const removed = await deps.deleteAuthUser(created.id);
      if (removed.error) return json(500, { ok: false, error: `${MSG.rollbackFailed} ${removed.error}` });
      return json(500, { ok: false, error: MSG.rolledBack });
    }
    return json(200, { ok: true, message: MSG.savedAccount, account });
  }

  const userId = typeof body.user_id === "string" ? body.user_id : "";
  if (!UUID.test(userId)) return json(400, { ok: false, error: MSG.badRequest });

  if (op === "update_role") {
    if (userId === callerId) return json(403, { ok: false, error: MSG.selfRole });
    const role = typeof body.role === "string" ? body.role : "";
    const station = typeof body.station_code === "string" ? body.station_code : null;
    if (!isRole(role)) return json(400, { ok: false, error: MSG.badRequest });
    if (role === "petugas" && !station) return json(400, { ok: false, error: MSG.stationRequired });
    if (role !== "petugas" && station) return json(400, { ok: false, error: MSG.stationForbidden });
    const updated = await deps.updateRole({ eventId, userId, role, stationCode: station });
    if (updated.error === "not_found") return json(404, { ok: false, error: MSG.notFound });
    if (updated.error === "bad_station") return json(400, { ok: false, error: MSG.stationUnknown });
    if (updated.error) return json(500, { ok: false, error: MSG.badRequest });
    try {
      await deps.audit({ actorId: callerId, eventId, action: "update_role", targetId: userId });
    } catch {
      return json(500, { ok: false, error: MSG.auditFailed });
    }
    return json(200, { ok: true, message: MSG.savedRole, account: updated.account });
  }

  const password = typeof body.password === "string" ? body.password : "";
  const issue = passwordIssue(password);
  if (issue) return json(400, { ok: false, error: issue });
  if (!(await deps.targetIsStaff(eventId, userId))) return json(404, { ok: false, error: MSG.notFound });
  const changed = await deps.setPassword(userId, password);
  if (changed.error === "rate") return json(429, { ok: false, error: MSG.rate });
  if (changed.error) return json(500, { ok: false, error: MSG.badRequest });
  if (userId !== callerId) await deps.revokeSessions(userId);
  try {
    await deps.audit({ actorId: callerId, eventId, action: "set_password", targetId: userId });
  } catch {
    return json(500, { ok: false, error: MSG.auditFailed });
  }
  return json(200, { ok: true, message: MSG.savedPassword });
}
