import { useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import type { Membership } from "../App";
import { supabase } from "../lib/supabase";

interface Row {
  id: string;
  participant_no: string;
  full_name: string;
  event_classes: { name: string; sort_order: number } | { name: string; sort_order: number }[] | null;
  event_groups: { code: string } | { code: string }[] | null;
}

function one<T>(value: T | T[] | null): T | null {
  if (!value) return null;
  return Array.isArray(value) ? value[0] ?? null : value;
}

export function ParticipantsPage() {
  const { eventId, membership } = useOutletContext<{ eventId: string; membership: Membership }>();
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase!
      .from("participants")
      .select("id, participant_no, full_name, event_classes(name, sort_order), event_groups(code)")
      .eq("event_id", eventId)
      .then(({ data, error: queryError }) => {
        if (queryError) setError(queryError.message);
        else {
          const list = (data ?? []) as Row[];
          list.sort((a, b) => (one(a.event_classes)?.sort_order ?? 0) - (one(b.event_classes)?.sort_order ?? 0) || a.participant_no.localeCompare(b.participant_no));
          setRows(list);
        }
      });
  }, [eventId]);

  if (membership.role === "koordinator") return <p>Koordinator melihat rekap, bukan nama siswa.</p>;
  if (error) return <p role="alert">{error}</p>;
  const station = membership.stationCode ?? "umum";
  return (
    <div className="card">
      <h2>Peserta ({rows.length})</h2>
      <table>
        <thead><tr><th>No</th><th>Nama</th><th>Kelas</th><th>Kelompok</th><th></th></tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>{row.participant_no}</td>
              <td>{row.full_name}</td>
              <td>{one(row.event_classes)?.name}</td>
              <td>{one(row.event_groups)?.code}</td>
              <td>{membership.role === "petugas" && <Link to={`/kegiatan/${eventId}/p/${row.id}/${station}`}>Isi pos</Link>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
