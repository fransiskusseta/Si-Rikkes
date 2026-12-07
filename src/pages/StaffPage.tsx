import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import type { Membership } from "../App";
import { errorText } from "../lib/api";
import { supabase } from "../lib/supabase";

interface Member { id: string; role: string; status: string; user_id: string; event_stations: { code: string } | { code: string }[] | null }

export function StaffPage() {
  const { eventId, membership } = useOutletContext<{ eventId: string; membership: Membership }>();
  const [rows, setRows] = useState<Member[]>([]);
  const [userId, setUserId] = useState("");
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState("petugas");
  const [station, setStation] = useState("umum");
  const [message, setMessage] = useState<string | null>(null);

  async function load() {
    const { data, error } = await supabase!.from("event_memberships").select("id, role, status, user_id, event_stations(code)").eq("event_id", eventId);
    if (error) setMessage(errorText(error));
    else setRows((data ?? []) as Member[]);
  }
  useEffect(() => { void load(); }, [eventId]);
  if (membership.role !== "admin") return <p>Hanya admin yang mengelola petugas.</p>;

  return (
    <div className="card">
      <h2>Petugas</h2>
      <p className="muted">Buat akun di Supabase Auth lebih dulu, lalu tempel UUID-nya. Satu kegiatan boleh punya lebih dari satu admin. Petugas tidak dapat menaikkan perannya sendiri.</p>
      <ul>
        {rows.map((row) => {
          const stationCode = Array.isArray(row.event_stations) ? row.event_stations[0]?.code : row.event_stations?.code;
          return (
            <li key={row.id}>
              {row.role} {stationCode ? `(${stationCode})` : ""} · {row.status} · {row.user_id}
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
        const { error } = await supabase!.rpc("add_membership", {
          p_event_id: eventId,
          p_user_id: userId.trim(),
          p_role: role,
          p_station_code: role === "petugas" ? station : null,
          p_full_name: fullName,
        });
        setMessage(error ? errorText(error) : "Petugas tersimpan.");
        if (!error) await load();
      }}>
        <label>Nama<input value={fullName} onChange={(event) => setFullName(event.target.value)} required /></label>
        <label>UUID pengguna<input value={userId} onChange={(event) => setUserId(event.target.value)} required /></label>
        <label>Peran
          <select value={role} onChange={(event) => setRole(event.target.value)}>
            {["admin", "registrasi", "petugas", "verifikator", "koordinator", "petugas_cetak"].map((item) => <option key={item}>{item}</option>)}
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
      {message && <p>{message}</p>}
    </div>
  );
}
