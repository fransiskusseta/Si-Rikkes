import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { safeNext } from "../lib/sessionGate";
import { configError, supabase } from "../lib/supabase";

export function LoginPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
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
          const { error } = await supabase.auth.signInWithPassword({ email, password });
          setBusy(false);
          if (error) {
            setMessage("Masuk gagal. Periksa email dan kata sandi.");
            return;
          }
          navigate(safeNext(params.get("next")) ?? "/kegiatan");
        }}
      >
        <label>
          Email
          <input aria-label="Email" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </label>
        <label>
          Kata sandi
          <input aria-label="Kata sandi" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
        </label>
        <button type="submit" disabled={busy}>Masuk</button>
        {message && <p role="alert">{message}</p>}
        <p className="muted">Tidak ada pendaftaran mandiri. Akun petugas dibuat oleh admin kegiatan.</p>
      </form>
    </main>
  );
}
