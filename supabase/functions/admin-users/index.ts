import { createClient } from "npm:@supabase/supabase-js@2.86.2";
import { handleAdminUsers, type AccountRow, type AdminDeps, type StaffRole } from "./handler.ts";

const allowedOrigins = new Set([
  "https://si-rikkes-web.onrender.com",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:4173",
  "http://127.0.0.1:4173",
]);

function corsFor(request: Request) {
  const origin = request.headers.get("Origin");
  const allow = origin && allowedOrigins.has(origin) ? origin : "https://si-rikkes-web.onrender.com";
  return {
    "Access-Control-Allow-Origin": allow,
    Vary: "Origin",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
}

function json(request: Request, status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsFor(request), "Content-Type": "application/json" } });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsFor(request) });
  if (request.method !== "POST") return json(request, 405, { ok: false, error: "Gunakan POST." });
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !serviceKey) return json(request, 500, { ok: false, error: "Fungsi belum dikonfigurasi." });
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const header = request.headers.get("Authorization") ?? "";
  const jwt = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  let raw: unknown = {};
  try {
    raw = await request.json();
  } catch {
    raw = {};
  }
  const deps: AdminDeps = {
    async callerId(token) {
      const { data, error } = await admin.auth.getUser(token);
      if (error || !data.user) return null;
      return data.user.id;
    },
    async callerRole(userId, eventId) {
      const { data } = await admin.from("event_memberships").select("role").eq("event_id", eventId).eq("user_id", userId).eq("status", "active").maybeSingle();
      return (data?.role as string | undefined) ?? null;
    },
    async listAccounts(eventId) {
      const { data, error } = await admin.from("event_memberships").select("user_id, role, status, event_stations(code)").eq("event_id", eventId).eq("status", "active");
      if (error || !data) return [];
      const ids = data.map((row) => String(row.user_id));
      const profiles = ids.length
        ? await admin.from("staff_profiles").select("user_id, full_name, username").in("user_id", ids)
        : { data: [] };
      const names = new Map((profiles.data ?? []).map((row) => [String(row.user_id), String(row.full_name)]));
      const usernames = new Map((profiles.data ?? []).map((row) => [String(row.user_id), String(row.username ?? "")]));
      const emails = new Map<string, string>();
      await Promise.all(ids.map(async (id) => {
        const user = await admin.auth.admin.getUserById(id);
        emails.set(id, user.data.user?.email ?? "");
      }));
      return data.map((row) => {
        const station = row.event_stations as { code: string } | { code: string }[] | null;
        const code = Array.isArray(station) ? station[0]?.code ?? null : station?.code ?? null;
        const account: AccountRow = {
          user_id: String(row.user_id),
          full_name: names.get(String(row.user_id)) ?? "",
          username: usernames.get(String(row.user_id)) ?? "",
          email: emails.get(String(row.user_id)) ?? "",
          role: row.role as StaffRole,
          station_code: code,
          status: String(row.status),
        };
        return account;
      });
    },
    async usernameTaken(username) {
      const { data } = await admin.from("staff_profiles").select("user_id").eq("username", username).maybeSingle();
      return Boolean(data?.user_id);
    },
    async emailTaken(email) {
      for (let page = 1; page <= 5; page += 1) {
        const listed = await admin.auth.admin.listUsers({ page, perPage: 200 });
        const users = listed.data.users ?? [];
        if (users.some((user) => user.email?.toLowerCase() === email)) return true;
        if (users.length < 200) return false;
      }
      return false;
    },
    async createAuthUser(email, password) {
      const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (error) {
        const text = error.message.toLowerCase();
        if (text.includes("already") || text.includes("registered") || text.includes("exists")) return { error: "duplicate" as const };
        if (error.status === 429) return { error: "rate" as const };
        return { error: "other" as const };
      }
      if (!data.user) return { error: "other" as const };
      return { id: data.user.id };
    },
    async deleteAuthUser(userId) {
      const { error } = await admin.auth.admin.deleteUser(userId);
      return { error: error ? error.message : null };
    },
    async insertStaff(input) {
      let stationId: string | null = null;
      if (input.role === "petugas") {
        const station = await admin.from("event_stations").select("id").eq("event_id", input.eventId).eq("code", input.stationCode).maybeSingle();
        if (!station.data?.id) return { error: "bad_station" as const };
        stationId = String(station.data.id);
      }
      const profile = await admin.from("staff_profiles").upsert({
        user_id: input.userId,
        full_name: input.fullName,
        ...(input.username ? { username: input.username } : {}),
      });
      if (profile.error) return { error: "db" as const };
      const membership = await admin.from("event_memberships").insert({
        event_id: input.eventId,
        user_id: input.userId,
        role: input.role,
        station_id: stationId,
        status: "active",
      });
      if (membership.error) {
        if (membership.error.code === "23505") return { error: "duplicate" as const };
        return { error: "db" as const };
      }
      return { error: null };
    },
    async updateRole(input) {
      let stationId: string | null = null;
      if (input.role === "petugas") {
        const station = await admin.from("event_stations").select("id").eq("event_id", input.eventId).eq("code", input.stationCode).maybeSingle();
        if (!station.data?.id) return { error: "bad_station" as const };
        stationId = String(station.data.id);
      }
      const existing = await admin.from("event_memberships").select("id, status").eq("event_id", input.eventId).eq("user_id", input.userId).maybeSingle();
      if (!existing.data) return { error: "not_found" as const };
      const saved = await admin.from("event_memberships").update({ role: input.role, station_id: stationId, status: "active" }).eq("id", existing.data.id).select("user_id, role, status, event_stations(code)").single();
      if (saved.error || !saved.data) return { error: "db" as const };
      const profile = await admin.from("staff_profiles").select("full_name, username").eq("user_id", input.userId).maybeSingle();
      const user = await admin.auth.admin.getUserById(input.userId);
      const station = saved.data.event_stations as { code: string } | { code: string }[] | null;
      return {
        error: null,
        account: {
          user_id: input.userId,
          full_name: profile.data?.full_name ?? "",
          username: profile.data?.username ?? "",
          email: user.data.user?.email ?? "",
          role: saved.data.role as StaffRole,
          station_code: Array.isArray(station) ? station[0]?.code ?? null : station?.code ?? null,
          status: String(saved.data.status),
        },
      };
    },
    async targetIsStaff(eventId, userId) {
      const { data } = await admin.from("event_memberships").select("id").eq("event_id", eventId).eq("user_id", userId).eq("status", "active").maybeSingle();
      return Boolean(data);
    },
    async setPassword(userId, password) {
      const { error } = await admin.auth.admin.updateUserById(userId, { password });
      if (!error) return { error: null };
      if (error.status === 429) return { error: "rate" as const };
      return { error: "other" as const };
    },
    async revokeSessions(userId) {
      const response = await fetch(`${url}/auth/v1/admin/users/${userId}/logout`, {
        method: "POST",
        headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey },
      });
      if (!response.ok && response.status !== 404 && response.status !== 405) {
        await response.text().catch(() => "");
      }
    },
    async audit(row) {
      const { error } = await admin.from("audit_events").insert({
        actor_id: row.actorId,
        event_id: row.eventId,
        action: row.action,
        object_type: "user",
        object_id: row.targetId,
      });
      if (error) throw new Error(error.message);
    },
  };
  const result = await handleAdminUsers(jwt, raw, deps);
  return json(request, result.status, result.body);
});
