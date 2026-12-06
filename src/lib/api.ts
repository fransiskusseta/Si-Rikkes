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

export function errorText(error: { message?: string; code?: string; status?: number } | null): string {
  const message = error?.message ?? "";
  if (isSessionFailure(error)) return "Sesi berakhir, silakan masuk lagi.";
  if (error?.code === "40001" || message.includes("version_conflict")) {
    return "Data berubah di perangkat lain. Muat ulang. Simpanan ini belum masuk.";
  }
  if (message.includes("duplicate_finding")) return "Temuan yang sama sudah tercatat.";
  if (message.includes("tooth_status_conflict")) return "Status gigi bertentangan dengan temuan. Tidak disimpan.";
  if (message.includes("self_membership_forbidden")) return "Anda tidak dapat mengubah akses Anda sendiri.";
  if (message.includes("not_approved")) return "Laporan belum disahkan, jadi belum dicatat sebagai tercetak.";
  if (message.includes("normal_must_be_explicit")) return "Hasil normal harus dipilih secara eksplisit.";
  if (message.includes("explicit_normal_required")) return "Tekan tombol gigi yang diperiksa normal sebelum menyatakan pos normal.";
  if (message.includes("dental_findings_block_normal")) return "Masih ada temuan gigi, jadi pos tidak dapat dinyatakan normal.";
  if (message.includes("visus_required_for_normal")) return "Visus OD dan OS wajib diisi sebelum menyatakan mata normal.";
  if (message.includes("ent_findings_block_normal")) return "Masih ada temuan THT, jadi pos tidak dapat dinyatakan normal.";
  if (message.includes("umum_incomplete_for_normal")) return "Berat, tinggi, dan keluhan wajib diisi sebelum menyatakan umum normal.";
  if (message.includes("kelainan_needs")) return "Temuan atau catatan wajib diisi sebelum menyatakan ada kelainan.";
  if (message.includes("forbidden") || error?.code === "42501") return "Tidak ada izin.";
  if (message.includes("violates check constraint")) return "Simpanan ditolak server. Ulangi simpan; tidak ada bagian yang masuk.";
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
  let response: Response;
  try {
    response = await fetch(`${base}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(args),
    });
  } catch (error) {
    if (perfOn()) console.info(`[perf] rpc ${fn} ${Math.round(performance.now() - started)}ms`);
    return { data: null, error: { message: error instanceof Error ? error.message : "network", code: "network", details: "", hint: "", name: "network" } };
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
