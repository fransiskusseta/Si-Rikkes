import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import type { Membership } from "../App";
import { supabase } from "../lib/supabase";

interface Dash {
  registered: number;
  complete_all: number;
  ready_to_print: number;
  incomplete: number;
  by_station: { code: string; selesai: number; dalam_proses: number; tidak_dilakukan: number; belum: number }[];
  by_class: { name: string; registered: number; complete: number }[];
  by_group: { code: string; registered: number; complete: number }[];
  findings: { station: string; code: string; numerator: number; denominator: number }[];
  dental_index: { lengkap: number; parsial: number; mean_dmft: number | null; mean_dmft_permanent: number | null };
}

export function DashboardPage() {
  const { eventId, membership } = useOutletContext<{ eventId: string; membership: Membership }>();
  const [dash, setDash] = useState<Dash | null>(null);
  const [missing, setMissing] = useState<{ participant_no: string; full_name: string; class_name: string; missing_stations: string[] }[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error: dashError } = await supabase!.rpc("dashboard_aggregate", { p_event_id: eventId });
      if (cancelled) return;
      if (dashError) {
        setError(dashError.message);
        return;
      }
      setDash(data as Dash);
      if (membership.role === "koordinator" || membership.role === "petugas_cetak") return;
      const list = await supabase!.rpc("incomplete_participants", { p_event_id: eventId });
      if (!cancelled && !list.error) setMissing(list.data as typeof missing);
    })();
    return () => { cancelled = true; };
  }, [eventId, membership.role]);

  if (error) return <p role="alert">{error}</p>;
  if (!dash) return <p>Memuat progres…</p>;
  return (
    <>
      <div className="stat-grid">
        <div className="stat"><b>{dash.registered}</b> terdaftar</div>
        <div className="stat"><b>{dash.complete_all}</b> lengkap</div>
        <div className="stat"><b>{dash.incomplete}</b> belum lengkap</div>
        <div className="stat"><b>{dash.ready_to_print}</b> siap cetak resmi</div>
      </div>
      <div className="card">
        <h2>Pos</h2>
        <table>
          <thead><tr><th>Pos</th><th>Selesai</th><th>Proses</th><th>Tidak dilakukan</th><th>Belum</th></tr></thead>
          <tbody>
            {dash.by_station.map((row) => (
              <tr key={row.code}><td>{row.code}</td><td>{row.selesai}</td><td>{row.dalam_proses}</td><td>{row.tidak_dilakukan}</td><td>{row.belum}</td></tr>
            ))}
          </tbody>
        </table>
        <p className="muted">Belum diperiksa tidak dihitung sebagai normal.</p>
      </div>
      <div className="card">
        <h2>Kelas dan kelompok</h2>
        <ul>{dash.by_class.map((row) => <li key={row.name}>Kelas {row.name}: {row.complete}/{row.registered} lengkap</li>)}</ul>
        <ul>{dash.by_group.map((row) => <li key={row.code}>Kelompok {row.code}: {row.complete}/{row.registered} lengkap</li>)}</ul>
      </div>
      <div className="card">
        <h2>Temuan pada peserta yang dinilai</h2>
        <p className="muted">Penyebut adalah peserta yang posnya berstatus selesai, bukan seluruh yang terdaftar. dmft/DMFT rata-rata hanya dari indeks lengkap ({dash.dental_index.lengkap} lengkap, {dash.dental_index.parsial} parsial).</p>
        <ul>
          {dash.findings.map((row) => (
            <li key={`${row.station}-${row.code}`}>{row.station} · {row.code}: {row.numerator}/{row.denominator}</li>
          ))}
        </ul>
      </div>
      {membership.role !== "koordinator" && membership.role !== "petugas_cetak" && (
        <div className="card">
          <h2>Masih kurang</h2>
          <ul>
            {missing.slice(0, 40).map((row) => (
              <li key={row.participant_no}>{row.class_name} · {row.participant_no} · {row.full_name}: {row.missing_stations.join(", ")}</li>
            ))}
          </ul>
          {missing.length > 40 && <p>Menampilkan 40 dari {missing.length}.</p>}
        </div>
      )}
    </>
  );
}
