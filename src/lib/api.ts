import type { PostgrestError } from "@supabase/supabase-js";
import { perfOn } from "./perf";
import { accessTokenForData, installedGate, isSessionFailure } from "./sessionGate";
import { supabase } from "./supabase";

export type SaveState = "idle" | "saving" | "saved" | "error" | "stale";

export interface RpcResult {
  ok?: boolean;
  idempotent?: boolean;
  version?: number;
  id?: string;
  status?: string;
  errors?: { line: number; message: string }[];
  inserted?: number;
}

const SERVER_MESSAGE: Record<string, string> = {
  cannot_verify_incomplete: "Pos ini belum diperiksa, belum bisa disahkan.",
  not_approved: "Laporan belum disahkan, jadi belum dicatat sebagai tercetak.",
  examination_not_found: "Pemeriksaan tidak ditemukan.",
  event_closed: "Kegiatan sudah ditutup.",
  version_conflict: "Data berubah di perangkat lain. Muat ulang. Simpanan ini belum masuk.",
  duplicate_finding: "Temuan yang sama sudah tercatat.",
  tooth_status_conflict: "Status gigi bertentangan dengan temuan. Tidak disimpan.",
  self_membership_forbidden: "Anda tidak dapat mengubah akses Anda sendiri.",
  normal_must_be_explicit: "Hasil normal harus dipilih secara eksplisit.",
  explicit_normal_required: "Tekan tombol gigi yang diperiksa normal sebelum menyatakan pos normal.",
  dental_findings_block_normal: "Masih ada temuan gigi, jadi pos tidak dapat dinyatakan normal.",
  visus_required_for_normal: "Visus OD dan OS wajib diisi sebelum menyatakan mata normal.",
  ent_findings_block_normal: "Masih ada temuan THT, jadi pos tidak dapat dinyatakan normal.",
  ent_incomplete: "Pemeriksaan THT belum lengkap.",
  umum_incomplete_for_normal: "Berat, tinggi, dan keluhan wajib diisi sebelum menyatakan umum normal.",
  kelainan_needs_note: "Catatan wajib diisi sebelum menyatakan ada kelainan.",
  kelainan_needs_finding: "Temuan wajib diisi sebelum menyatakan ada kelainan.",
  station_mismatch: "Data pos tidak sesuai. Ulangi simpan.",
  bad_station: "Pos tidak dikenal.",
  bad_outcome: "Status hasil tidak valid.",
  bad_mode: "Tindakan tidak dikenali.",
  bad_kind: "Jenis ekspor tidak dikenali.",
  bad_role: "Peran tidak dikenali.",
  invalid_fdi: "Nomor gigi tidak valid.",
  invalid_shape: "Bentuk data tidak valid.",
  user_not_found: "Akun tidak ditemukan.",
  station_not_found: "Pos tidak ditemukan pada kegiatan ini.",
  station_not_allowed: "Pos hanya untuk peran petugas.",
  not_found: "Data tidak ditemukan.",
  wrong_station: "Temuan ini bukan untuk pos tersebut.",
  birth_date_future: "Tanggal lahir tidak boleh di masa depan.",
  mutation_required: "Simpanan tidak punya identitas. Ulangi.",
  mutation_id_conflict: "Simpanan ini bentrok. Ulangi.",
  forbidden: "Tidak ada izin.",
  unauthenticated: "Sesi berakhir, silakan masuk lagi.",
  invalid_username: "Nama pengguna 3–32 karakter: huruf kecil, angka, titik, garis bawah, atau strip.",
  username_taken: "Nama pengguna sudah terdaftar.",
};

export function errorText(error: { message?: string; code?: string; status?: number } | null): string {
  const message = error?.message ?? "";
  if (isSessionFailure(error)) return "Sesi berakhir, silakan masuk lagi.";
  if (error?.code === "40001" || message.includes("version_conflict")) return SERVER_MESSAGE.version_conflict;
  for (const [code, text] of Object.entries(SERVER_MESSAGE)) {
    if (message.includes(code)) return text;
  }
  if (message.includes("violates check constraint")) return "Simpanan ditolak server. Ulangi simpan; tidak ada bagian yang masuk.";
  if (/^[a-z][a-z0-9_]+$/.test(message)) return "Permintaan ditolak server.";
  return message || "Gagal menyimpan. Server belum mengonfirmasi.";
}

const sessionMissing = { message: "session_missing", code: "401", details: "", hint: "", name: "AuthSessionMissing" };

export async function authToken(): Promise<string | null> {
  const gate = installedGate();
  const client = supabase;
  if (!gate || !client) return null;
  return accessTokenForData(gate, async () => {
    const { data } = await client.auth.getSession();
    return data.session?.access_token ?? null;
  });
}

export async function rpc<T = RpcResult>(fn: string, args: Record<string, unknown>): Promise<{ data: T | null; error: PostgrestError | null }> {
  const base = import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, "");
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!base || !key || !supabase) return { data: null, error: { message: "Supabase belum dikonfigurasi.", code: "config", details: "", hint: "", name: "config" } };
  const token = await authToken();
  if (!token) return { data: null, error: sessionMissing };
  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 40_000);
  let response: Response;
  try {
    response = await fetch(`${base}/rest/v1/rpc/${fn}`, {
      method: "POST",
      signal: controller.signal,
      headers: {
        apikey: key,
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(args),
    });
  } catch (error) {
    if (perfOn()) console.info(`[perf] rpc ${fn} ${Math.round(performance.now() - started)}ms`);
    const timedOut = error instanceof DOMException && error.name === "AbortError";
    return { data: null, error: { message: timedOut ? "Waktu habis. Periksa koneksi, lalu coba lagi." : error instanceof Error ? error.message : "network", code: timedOut ? "timeout" : "network", details: "", hint: "", name: "network" } };
  } finally {
    clearTimeout(timer);
  }
  if (perfOn()) console.info(`[perf] rpc ${fn} ${Math.round(performance.now() - started)}ms`);
  const text = await response.text();
  let body: (T & { message?: string; code?: string; details?: string; hint?: string }) | null = null;
  if (text) {
    try {
      body = JSON.parse(text) as T & { message?: string; code?: string; details?: string; hint?: string };
    } catch {
      body = null;
    }
  }
  if (!response.ok) {
    return {
      data: null,
      error: {
        message: body?.message ?? response.statusText,
        code: body?.code ?? String(response.status),
        details: body?.details ?? "",
        hint: body?.hint ?? "",
        name: "PostgrestError",
        status: response.status,
      } as PostgrestError,
    };
  }
  return { data: (body as T | null) ?? null, error: null };
}

export function newMutationId(): string {
  return crypto.randomUUID();
}

export function userIdFromAccessToken(token: string): string | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const padded = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
    const json = JSON.parse(atob(padded)) as { sub?: string };
    return typeof json.sub === "string" ? json.sub : null;
  } catch {
    return null;
  }
}
