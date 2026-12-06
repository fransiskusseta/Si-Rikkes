import { authToken } from "./api";
import { perfOn } from "./perf";
import type { AccountRow } from "../../supabase/functions/admin-users/handler";

export type { AccountRow };

export async function callAdminUsers(body: Record<string, unknown>): Promise<{ status: number; body: { ok?: boolean; error?: string; message?: string; account?: AccountRow; accounts?: AccountRow[] } }> {
  const base = import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, "");
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  const token = await authToken();
  if (!base || !key || !token) {
    return { status: 401, body: { ok: false, error: "Sesi berakhir, silakan masuk lagi." } };
  }
  const started = performance.now();
  let response: Response;
  try {
    response = await fetch(`${base}/functions/v1/admin-users`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  } catch {
    return { status: 0, body: { ok: false, error: "Tidak terhubung. Coba lagi." } };
  } finally {
    if (perfOn()) console.info(`[perf] admin-users ${Math.round(performance.now() - started)}ms`);
  }
  const payload = await response.json().catch(() => ({ ok: false, error: "Jawaban server tidak terbaca." }));
  return { status: response.status, body: payload };
}
