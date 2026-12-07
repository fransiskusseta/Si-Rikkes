import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  RESET_COOLDOWN_MS,
  RESET_SENT_MESSAGE,
  recoveryRedirectTo,
  resetCooldownRemaining,
  startResetCooldown,
} from "../lib/passwordReset";
import { configError, supabase } from "../lib/supabase";

function browserStore(): Storage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [notice, setNotice] = useState<string | null>(configError());
  const [left, setLeft] = useState(0);
  const [sending, setSending] = useState(false);
  const blocked = configError();

  useEffect(() => {
    const store = browserStore();
    if (!store) return;
    const tick = () => setLeft(resetCooldownRemaining(Date.now(), store));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [notice]);

  return (
    <ForgotPasswordView
      email={email}
      notice={notice}
      secondsLeft={Math.ceil(left / 1000)}
      disabled={Boolean(blocked) || left > 0 || sending}
      onEmail={setEmail}
      onSubmit={async () => {
        if (blocked || !supabase) {
          setNotice(blocked ?? "Supabase belum dikonfigurasi.");
          return;
        }
        const store = browserStore();
        if (store && resetCooldownRemaining(Date.now(), store) > 0) return;
        setSending(true);
        try {
          await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: recoveryRedirectTo(window.location.origin) });
        } catch {
          // The same sentence is shown whether or not the address exists.
        }
        if (store) startResetCooldown(Date.now(), store);
        setLeft(RESET_COOLDOWN_MS);
        setSending(false);
        setNotice(RESET_SENT_MESSAGE);
      }}
    />
  );
}

export function ForgotPasswordView(props: {
  email: string;
  notice: string | null;
  secondsLeft: number;
  disabled: boolean;
  onEmail: (value: string) => void;
  onSubmit: () => void;
}) {
  return (
    <main>
      <h1>Lupa password</h1>
      <p>Masukkan email akun petugas. Jika email itu terdaftar, kami mengirim tautan untuk membuat password baru.</p>
      <form
        className="card"
        onSubmit={(event) => {
          event.preventDefault();
          props.onSubmit();
        }}
      >
        <label>
          Email
          <input aria-label="Email" type="email" autoComplete="username" value={props.email} onChange={(event) => props.onEmail(event.target.value)} required />
        </label>
        <button type="submit" disabled={props.disabled}>
          {props.secondsLeft > 0 ? `Tunggu ${props.secondsLeft} dtk` : "Kirim tautan reset"}
        </button>
        {props.notice && <p role="status">{props.notice}</p>}
        <p><Link to="/masuk">Kembali ke masuk</Link></p>
      </form>
    </main>
  );
}
