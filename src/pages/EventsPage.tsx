import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { authToken, errorText, userIdFromAccessToken } from "../lib/api";
import { leaveImmediately } from "../lib/sessionGate";
import { supabase } from "../lib/supabase";

interface EventRow { id: string; name: string; event_date: string; location: string; status: string }

export function EventsPage() {
  const navigate = useNavigate();
  const [rows, setRows] = useState<EventRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  async function load() {
    const token = await authToken();
    if (!supabase || !token) {
      setLoaded(true);
      return;
    }
    const userId = userIdFromAccessToken(token);
    const { data, error } = await supabase.from("events").select("id, name, event_date, location, status, event_memberships!inner(role)").eq("event_memberships.user_id", userId ?? "").order("event_date").setHeader("Authorization", `Bearer ${token}`);
    if (error) setMessage(errorText(error));
    else {
      const list = (data ?? []) as (EventRow & { event_memberships: { role: string }[] | { role: string } | null })[];
      setIsAdmin(list.some((row) => {
        const membership = row.event_memberships;
        const roles = Array.isArray(membership) ? membership : membership ? [membership] : [];
        return roles.some((item) => item.role === "admin");
      }));
      setRows(list);
    }
    setLoaded(true);
  }

  useEffect(() => { void load(); }, []);

  return (
    <main>
      <header className="app-header">
        <strong>SI-RIKKES</strong>
        <span className="row">
          <Link to="/ganti-password">Ganti password saya</Link>
          <button type="button" className="secondary" onClick={() => leaveImmediately((to) => navigate(to, { replace: true }), () => supabase?.auth.signOut() ?? Promise.resolve())}>Keluar</button>
        </span>
      </header>
      <div className="card">
        <h1>Kegiatan</h1>
        {!loaded && <p role="status">Memuat kegiatan…</p>}
        {loaded && rows.length === 0 && <p>Belum ada kegiatan pada akun ini. Admin yang sudah punya kegiatan dapat membuat kegiatan baru. Admin pertama ditambahkan lewat SQL oleh pemilik proyek.</p>}
        <ul>
          {rows.map((row) => (
            <li key={row.id}><Link to={`/kegiatan/${row.id}`}>{row.name}</Link> · {row.event_date} · {row.location} · {row.status}</li>
          ))}
        </ul>
      </div>
      {isAdmin && <form
        className="card"
        onSubmit={async (event) => {
          event.preventDefault();
          const { data, error } = await supabase!.rpc("create_event", {
            p_name: name,
            p_activity_kind: "sekolah",
            p_location: "Belum diisi",
            p_event_date: new Date().toISOString().slice(0, 10),
            p_institution_name: "Rumkital Dr. Midiyato Suratani",
            p_school_name: name,
            p_notes: null,
          });
          if (error) setMessage(errorText(error));
          else {
            setMessage("Kegiatan tersimpan.");
            navigate(`/kegiatan/${data as string}`);
          }
        }}
      >
        <h2>Kegiatan baru</h2>
        <label>Nama<input value={name} onChange={(event) => setName(event.target.value)} required minLength={3} /></label>
        <button type="submit">Buat draf</button>
      </form>}
      {message && <p role="alert">{message}</p>}
    </main>
  );
}
