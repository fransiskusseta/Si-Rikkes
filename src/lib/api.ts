import type { PostgrestError } from "@supabase/supabase-js";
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

export function errorText(error: { message?: string; code?: string } | null): string {
  const message = error?.message ?? "";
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
  if (message.includes("violates check constraint")) return "Nilai tidak lolos validasi server. Tidak disimpan.";
  return message || "Gagal menyimpan. Server belum mengonfirmasi.";
}

export async function rpc(fn: string, args: Record<string, unknown>): Promise<{ data: RpcResult | null; error: PostgrestError | null }> {
  if (!supabase) return { data: null, error: { message: "Supabase belum dikonfigurasi.", code: "config", details: "", hint: "", name: "config" } };
  const { data, error } = await supabase.rpc(fn, args);
  return { data: (data as RpcResult | null) ?? null, error };
}

export function newMutationId(): string {
  return crypto.randomUUID();
}
