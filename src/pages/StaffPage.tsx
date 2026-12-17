import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import type { Membership } from "../App";
import { errorText } from "../lib/api";
import { supabase } from "../lib/supabase";

interface Member { id: string; role: string; status: string; user_id: string; username: string | null; event_stations: { code: string } | { code: string }[] | null }

const ROLES = ["admin", "registrasi", "petugas", "verifikator", "koordinator", "petugas_cetak"];

export function StaffPage() {
  const { eventId, membership } = useOutletContext<{ eventId: string; membership: Membership }>();
  const [rows, setRows] = useState<Member[]>([]);
  const [email, setEmail] = useState("");
  const [userId, setUserId] = useState("");
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState("petugas");
  const [station, setStation] = useState("umum");
  const [message, setMessage] = useState<string | null>(null);

  async function load() {
    const { data, error } = await supabase!.from("event_memberships").select("id, role, status, user_id, event_stations(code)").eq("event_id", eventId);
    if (error) {
      setMessage(errorText(error));
      return;
    }
    const members = (data ?? []) as Omit<Member, "username">[];
    const ids = members.map((row) => row.user_id);
    const profiles = ids.length
      ? await supabase!.from("staff_profiles").select("user_id, username").in("user_id", ids)
      : { data: [], error: null };
    const names = new Map((profiles.data ?? []).map((row) => [String(row.user_id), (row.username as string | null) ?? null]));
    setRows(members.map((row) => ({ ...row, username: names.get(row.user_id) ?? null })));
  }
  useEffect(() => { void load(); }, [eventId]);
  if (membership.role !== "admin") return <p>Hanya admin yang mengelola petugas.</p>;

  return (
    <div className="card">
      <h2>Petugas</h2>
      <p className="muted">Tambahkan orang yang sudah punya akun, dengan nama pengguna atau email. Satu orang punya satu peran pada kegiatan ini. Satu kegiatan boleh punya lebih dari satu admin.</p>
      <ul>
        {rows.map((row) => {
          const stationCode = Array.isArray(row.event_stations) ? row.event_stations[0]?.code : row.event_stations?.code;
          return (
            <li key={row.id}>
              {row.username || "—"} · {row.role} {stationCode ? `(${stationCode})` : ""} · {row.status} · {row.user_id}
              {row.status === "active" && (
                <button type="button" className="secondary" onClick={async () => {
                  const { error } = await supabase!.rpc("revoke_membership", { p_membership_id: row.id });
                  setMessage(error ? errorText(error) : "Akses dicabut.");
                  await load();
                }}>Cabut</button>
              )}
            </li>
          );
        })}
      </ul>
      <form onSubmit={async (event) => {
        event.preventDefault();
        const { error } = await supabase!.rpc("add_event_member_by_email", {
          p_event_id: eventId,
          p_email: email.trim(),
          p_role: role,
          p_station_code: role === "petugas" ? station : null,
          p_full_name: fullName.trim() || null,
        });
        setMessage(error ? errorText(error) : "Petugas tersimpan.");
        if (!error) {
          setEmail("");
          await load();
        }
      }}>
        <label>Nama pengguna atau email<input aria-label="Nama pengguna atau email" type="text" value={email} onChange={(event) => setEmail(event.target.value)} required autoCapitalize="none" /></label>
        <label>Nama (opsional)<input value={fullName} onChange={(event) => setFullName(event.target.value)} /></label>
        <label>Peran
          <select value={role} onChange={(event) => setRole(event.target.value)}>
            {ROLES.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        {role === "petugas" && (
          <label>Pos
            <select value={station} onChange={(event) => setStation(event.target.value)}>
              {["umum", "gigi", "tht", "mata"].map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>
        )}
        <button type="submit">Tambah</button>
      </form>
      <details>
        <summary>Lanjutan: tambah dengan UUID</summary>
        <form onSubmit={async (event) => {
          event.preventDefault();
          const { error } = await supabase!.rpc("add_membership", {
            p_event_id: eventId,
            p_user_id: userId.trim(),
            p_role: role,
            p_station_code: role === "petugas" ? station : null,
            p_full_name: fullName.trim() || "Petugas",
          });
          setMessage(error ? errorText(error) : "Petugas tersimpan.");
          if (!error) await load();
        }}>
          <label>UUID pengguna<input value={userId} onChange={(event) => setUserId(event.target.value)} required /></label>
          <button type="submit">Tambah dengan UUID</button>
        </form>
      </details>
      {message && <p role="status">{message}</p>}
    </div>
  );
}
