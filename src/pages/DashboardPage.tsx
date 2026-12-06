import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import type { Membership } from "../App";
import { clinicalFindingLabel } from "../lib/report/labels";
import { readBootstrap, subscribeBootstrap, type EventBootstrap } from "../lib/sessionCache";

type Dash = EventBootstrap["dashboard"];

export function DashboardPage() {
  const { eventId, membership } = useOutletContext<{ eventId: string; membership: Membership }>();
  const [dash, setDash] = useState<Dash | null>(null);
  const [missing, setMissing] = useState<{ participant_no: string; full_name: string; class_name: string; missing_stations: string[] }[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const apply = () => {
      const boot = readBootstrap(eventId);
      if (!boot) return;
      setDash(boot.dashboard);
      setMissing(boot.incomplete ?? []);
      setError(null);
    };
    apply();
    return subscribeBootstrap(apply);
  }, [eventId]);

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
            <li key={`${row.station}-${row.code}`}>{row.station} · {clinicalFindingLabel(row.code)}: {row.numerator}/{row.denominator}</li>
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
