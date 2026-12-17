import { useState } from "react";
import { Link } from "react-router-dom";
import { MSG, passwordIssue, randomPassword } from "../../supabase/functions/admin-users/handler";
import { supabase } from "../lib/supabase";

export function ChangePasswordPage() {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <main>
      <header className="app-header">
        <strong>SI-RIKKES</strong>
        <Link to="/kegiatan">Ke daftar kegiatan</Link>
      </header>
      <form className="card" onSubmit={async (event) => {
        event.preventDefault();
        if (password !== confirm) {
          setMessage("Password dan konfirmasi belum sama.");
          return;
        }
        const issue = passwordIssue(password);
        if (issue) {
          setMessage(issue);
          return;
        }
        if (!supabase) {
          setMessage("Supabase belum dikonfigurasi.");
          return;
        }
        setBusy(true);
        const { error } = await supabase.auth.updateUser({ password });
        setBusy(false);
        if (error) {
          setMessage(error.message.toLowerCase().includes("session") ? "Sesi berakhir, silakan masuk lagi." : issue ?? MSG.passwordShort);
          return;
        }
        setPassword("");
        setConfirm("");
        setMessage(MSG.savedPassword);
      }}>
        <h1>Ganti password saya</h1>
        <label>Password baru
          <input aria-label="Password baru" type={show ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" required />
        </label>
        <label>Konfirmasi password
          <input aria-label="Konfirmasi password" type={show ? "text" : "password"} value={confirm} onChange={(event) => setConfirm(event.target.value)} autoComplete="new-password" required />
        </label>
        <button type="button" className="secondary" aria-pressed={show} onClick={() => setShow((value) => !value)}>{show ? "Sembunyikan" : "Tampilkan"}</button>
        <button type="button" className="secondary" onClick={() => { const next = randomPassword(); setPassword(next); setConfirm(next); }}>Buat acak</button>
        <button type="submit" disabled={busy}>Simpan password</button>
        {message && <p role="status">{message}</p>}
      </form>
    </main>
  );
}
