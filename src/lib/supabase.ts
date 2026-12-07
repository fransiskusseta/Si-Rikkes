import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { timedFetch } from "./perf";
import { installSessionGate } from "./sessionGate";

export function publishableKeyProblem(key: string | undefined): string | null {
  if (!key) return "VITE_SUPABASE_PUBLISHABLE_KEY belum diisi.";
  if (key.includes("service_role")) return "Kunci service_role tidak boleh dipakai di peramban.";
  const part = key.split(".")[1];
  if (!part) return null;
  try {
    const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
    const json = JSON.parse(atob(padded)) as { role?: string };
    if (json.role === "service_role") return "Kunci service_role tidak boleh dipakai di peramban.";
  } catch {
    return null;
  }
  return null;
}

export function configError(): string | null {
  const url = import.meta.env.VITE_SUPABASE_URL;
  if (!url) return "VITE_SUPABASE_URL belum diisi.";
  return publishableKeyProblem(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY);
}

function makeClient(): SupabaseClient | null {
  if (configError()) return null;
  const client = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      flowType: "pkce",
      lock: async (_name, _acquireTimeout, fn) => fn(),
    },
    global: {
      fetch: timedFetch(fetch),
    },
  });
  installSessionGate(client.auth);
  return client;
}

export const supabase = makeClient();
