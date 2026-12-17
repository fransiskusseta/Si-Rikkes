import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  PASSWORD_MIN_LENGTH,
  RESET_INVALID_MESSAGE,
  passwordProblem,
  recoveryBoot,
  setRecoveryBoot,
} from "../lib/passwordReset";
import { supabase } from "../lib/supabase";

export function NewPasswordPage() {
  const navigate = useNavigate();
  const boot = recoveryBoot();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [problem, setProblem] = useState<string | null>(boot.status === "invalid" ? RESET_INVALID_MESSAGE : null);
  const [busy, setBusy] = useState(false);

  if (boot.status !== "ready") {
    return (
      <NewPasswordUnavailable
        message={problem ?? "Buka tautan reset dari email, atau minta tautan baru."}
      />
    );
  }

  return (
    <main>
      <h1>Buat password baru</h1>
      <form
        className="card"
        onSubmit={async (event) => {
          event.preventDefault();
          const issue = passwordProblem(password, confirm);
          if (issue) {
            setProblem(issue);
            return;
          }
          if (!supabase) {
            setProblem("Supabase belum dikonfigurasi.");
            return;
          }
          setBusy(true);
          setProblem(null);
          const { error } = await supabase.auth.updateUser({ password });
          if (error) {
            setBusy(false);
            const expired = /expired|invalid|session|jwt/i.test(error.message);
            if (expired) {
              setRecoveryBoot({ status: "invalid" });
              await supabase.auth.signOut({ scope: "local" });
            }
            setProblem(expired ? RESET_INVALID_MESSAGE : `Password tidak memenuhi ketentuan. Gunakan minimal ${PASSWORD_MIN_LENGTH} karakter.`);
            return;
          }
          await supabase.auth.signOut({ scope: "local" });
          setRecoveryBoot({ status: "idle" });
          navigate("/masuk?baru=1", { replace: true });
        }}
      >
        <label>
          Password baru
          <input aria-label="Password baru" type={show ? "text" : "password"} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={PASSWORD_MIN_LENGTH} required />
        </label>
        <label>
          Konfirmasi password
          <input aria-label="Konfirmasi password" type={show ? "text" : "password"} autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} minLength={PASSWORD_MIN_LENGTH} required />
        </label>
        <button type="button" className="secondary" aria-pressed={show} onClick={() => setShow((value) => !value)}>
          {show ? "Sembunyikan" : "Tampilkan"}
        </button>
        <p className="muted">Minimal {PASSWORD_MIN_LENGTH} karakter.</p>
        <button type="submit" disabled={busy}>Simpan password</button>
        {problem && <p role="alert">{problem}</p>}
      </form>
    </main>
  );
}

export function NewPasswordUnavailable(props: { message: string }) {
  return (
    <main>
      <h1>Buat password baru</h1>
      <div className="card">
        <p role="alert">{props.message}</p>
        <p><Link to="/lupa-password">Minta tautan baru</Link></p>
      </div>
    </main>
  );
}
