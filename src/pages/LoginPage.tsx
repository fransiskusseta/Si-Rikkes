import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { authToken, userIdFromAccessToken } from "../lib/api";
import { RESET_SAVED_MESSAGE } from "../lib/passwordReset";
import { signInWithPassword } from "../lib/signIn";
import { browserStorage, clearDeadStoredSession, consumeReturn, endLogoutRedirect, parseExamPath, postLoginDestination } from "../lib/sessionGate";
import { configError, supabase } from "../lib/supabase";

async function membershipForEvent(eventId: string): Promise<{ role: string; stationCode: string | null } | null> {
  const token = await authToken();
  if (!token || !supabase) return null;
  const userId = userIdFromAccessToken(token);
  if (!userId) return null;
  const { data, error } = await supabase
    .from("event_memberships")
    .select("role, event_stations(code)")
    .eq("event_id", eventId)
    .eq("user_id", userId)
    .eq("status", "active")
    .setHeader("Authorization", `Bearer ${token}`)
    .maybeSingle();
  if (error || !data) return null;
  const station = data.event_stations as { code: string } | { code: string }[] | null;
  const stationCode = Array.isArray(station) ? station[0]?.code ?? null : station?.code ?? null;
  return { role: String(data.role), stationCode };
}

export function LoginPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  useEffect(() => {
    endLogoutRedirect();
    let live = true;
    void (async () => {
      if (!supabase) return;
      const client = supabase;
      const { data } = await client.auth.getSession();
      if (!live || !data.session?.access_token) return;
      // A stored session the server already ended must not bounce back into the app.
      if (await clearDeadStoredSession(client.auth)) return;
      if (!live) return;
      navigate("/kegiatan", { replace: true });
    })();
    return () => {
      live = false;
    };
  }, [navigate]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState<string | null>(configError());
  const [busy, setBusy] = useState(false);
  const blocked = configError();

  return (
    <main>
      <h1>SI-RIKKES</h1>
      <p>Pencatatan skrining kesehatan sekolah. Satu akun petugas, satu pos.</p>
      <form
        className="card"
        onSubmit={async (event) => {
          event.preventDefault();
          if (blocked || !supabase) {
            setMessage(blocked ?? "Supabase belum dikonfigurasi.");
            return;
          }
          setBusy(true);
          setMessage(null);
          const failure = await signInWithPassword(email, password);
          setBusy(false);
          if (failure) {
            setMessage(failure);
            return;
          }
          endLogoutRedirect();
          const next = consumeReturn(params.get("next"), params.get("ticket"), browserStorage());
          const form = next ? parseExamPath(next) : null;
          const membership = form ? await membershipForEvent(form.eventId) : null;
          navigate(postLoginDestination(next, membership));
        }}
      >
        <label>
          Nama pengguna atau email
          <input aria-label="Nama pengguna atau email" type="text" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </label>
        <label>
          Kata sandi
          <input aria-label="Kata sandi" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
        </label>
        <p><Link to="/lupa-password">Lupa password?</Link></p>
        <button type="submit" disabled={busy}>Masuk</button>
        {params.get("baru") === "1" && <p role="status">{RESET_SAVED_MESSAGE}</p>}
        {message && <p role="alert">{message}</p>}
        <p className="muted">Tidak ada pendaftaran mandiri. Akun petugas dibuat oleh admin kegiatan.</p>
      </form>
    </main>
  );
}
