import { useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import type { Membership } from "../App";
import { clinicalFindingLabel } from "../lib/report/labels";
import { readBootstrap, requestBootstrapRefresh, subscribeBootstrap, type EventBootstrap } from "../lib/sessionCache";

type Dash = EventBootstrap["dashboard"];
type MissingRow = { participant_no: string; full_name: string; class_name: string; missing_stations: string[] };
type MissingScope = "partial" | "none" | "all";

export function totalExamStations(stationCount: number): number {
  return Math.max(stationCount, 4);
}

export function filterMissingStudents(
  rows: MissingRow[],
  options: { className: string; station: string; scope: MissingScope; totalStations: number },
): { shown: MissingRow[]; partial: number; none: number; all: number } {
  const scoped = rows.filter((row) => {
    if (options.className && row.class_name !== options.className) return false;
    if (options.station && !row.missing_stations.includes(options.station)) return false;
    return true;
  });
  const partialRows = scoped.filter((row) => row.missing_stations.length > 0 && row.missing_stations.length < options.totalStations);
  const noneRows = scoped.filter((row) => row.missing_stations.length >= options.totalStations);
  const shown = options.scope === "partial" ? partialRows : options.scope === "none" ? noneRows : scoped;
  return { shown, partial: partialRows.length, none: noneRows.length, all: scoped.length };
}

export function DashboardPage() {
  const { eventId, membership } = useOutletContext<{ eventId: string; membership: Membership }>();
  const [dash, setDash] = useState<Dash | null>(null);
  const [missing, setMissing] = useState<MissingRow[]>([]);
  const [missingScope, setMissingScope] = useState<MissingScope>("partial");
  const [classFilter, setClassFilter] = useState("");
  const [stationFilter, setStationFilter] = useState("");
  const [queue, setQueue] = useState<{ participant_id: string; participant_no: string; full_name: string; class_name: string; station: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const apply = () => {
      const boot = readBootstrap(eventId);
      if (!boot) {
        setDash(null);
        setMissing([]);
        setQueue([]);
        return;
      }
      setDash(boot.dashboard);
      setMissing(boot.incomplete ?? []);
      setQueue(boot.awaiting_verification ?? []);
      setError(null);
    };
    apply();
    const unsubscribe = subscribeBootstrap(apply);
    const timer = window.setTimeout(() => {
      if (!readBootstrap(eventId)) setError("Waktu habis. Data progres belum masuk.");
    }, 40_000);
    return () => {
      unsubscribe();
      window.clearTimeout(timer);
    };
  }, [eventId, attempt]);

  if (error) {
    return (
      <p role="alert">
        {error}{" "}
        <button type="button" onClick={() => { setError(null); requestBootstrapRefresh(); setAttempt((value) => value + 1); }}>Coba lagi</button>
      </p>
    );
  }
  if (!dash) return <p>Memuat progres…</p>;
  return (
    <>
      <div className="stat-grid">
        <div className="stat"><b>{dash.registered}</b> terdaftar</div>
        <div className="stat"><b>{dash.complete_all}</b> lengkap</div>
        <div className="stat"><b>{dash.incomplete}</b> belum lengkap</div>
        <div className="stat"><b>{dash.verified_all ?? dash.ready_to_print}</b> {membership.role === "petugas" ? "disahkan di pos ini" : "siswa terverifikasi lengkap (4 pos)"}</div>
        <div className="stat"><b>{dash.ready_to_print}</b> siap cetak resmi</div>
      </div>
      <div className="card">
        <h2>Pos</h2>
        <table>
          <thead><tr><th>Pos</th><th>Selesai</th><th>Proses</th><th>Tidak dilakukan</th><th>Belum</th><th>Disahkan</th></tr></thead>
          <tbody>
            {dash.by_station.map((row) => (
              <tr key={row.code}><td>{row.code}</td><td>{row.selesai}</td><td>{row.dalam_proses}</td><td>{row.tidak_dilakukan}</td><td>{row.belum}</td><td>{row.disahkan ?? 0}</td></tr>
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
        <p className="muted">
          Penyebut temuan adalah peserta yang posnya berstatus selesai, bukan seluruh yang terdaftar.
          Rata-rata dmft gigi susu {dash.dental_index.mean_dmft ?? "—"} dari {dash.dental_index.n_dmft ?? "—"} siswa yang punya gigi susu dan indeks lengkap.
          Rata-rata DMFT gigi tetap {dash.dental_index.mean_dmft_permanent ?? "—"} dari {dash.dental_index.n_dmft_permanent ?? "—"} siswa yang punya gigi tetap dan indeks lengkap.
          ({dash.dental_index.lengkap} lengkap, {dash.dental_index.parsial} parsial. Siswa tanpa temuan ikut di penyebut.)
        </p>
        <ul>
          {dash.findings.map((row) => (
            <li key={`${row.station}-${row.code}`}>{row.station} · {clinicalFindingLabel(row.code)}: {row.numerator}/{row.denominator}</li>
          ))}
        </ul>
      </div>
      {(membership.role === "verifikator" || membership.role === "admin") && (
        <div className="card">
          <h2>Menunggu pengesahan</h2>
          {queue.length === 0 && <p>Tidak ada pos selesai yang belum disahkan.</p>}
          {queue[0] && <p><Link to={`/kegiatan/${eventId}/p/${queue[0].participant_id}/${queue[0].station}`}>Berikutnya: {queue[0].class_name} · {queue[0].participant_no} · {queue[0].full_name} · {queue[0].station}</Link></p>}
          <ul>
            {queue.slice(0, 40).map((row) => (
              <li key={`${row.participant_id}-${row.station}`}>
                <Link to={`/kegiatan/${eventId}/p/${row.participant_id}/${row.station}`}>{row.class_name} · {row.participant_no} · {row.full_name} · {row.station}</Link>
              </li>
            ))}
          </ul>
          {queue.length > 40 && <p>Menampilkan 40 dari {queue.length}.</p>}
        </div>
      )}
      {membership.role !== "koordinator" && membership.role !== "petugas_cetak" && (
        <MissingCard
          missing={missing}
          classes={[...new Set(dash.by_class.map((row) => row.name))]}
          stations={dash.by_station.map((row) => row.code)}
          totalStations={totalExamStations(dash.by_station.length)}
          scope={missingScope}
          classFilter={classFilter}
          stationFilter={stationFilter}
          onScope={setMissingScope}
          onClass={setClassFilter}
          onStation={setStationFilter}
        />
      )}
    </>
  );
}

function MissingCard(props: {
  missing: MissingRow[];
  classes: string[];
  stations: string[];
  totalStations: number;
  scope: MissingScope;
  classFilter: string;
  stationFilter: string;
  onScope: (scope: MissingScope) => void;
  onClass: (name: string) => void;
  onStation: (code: string) => void;
}) {
  const className = props.classes.includes(props.classFilter) ? props.classFilter : "";
  const station = props.stations.includes(props.stationFilter) ? props.stationFilter : "";
  const filtered = filterMissingStudents(props.missing, {
    className,
    station,
    scope: props.scope,
    totalStations: props.totalStations,
  });
  return (
    <div className="card">
      <h2>Masih kurang</h2>
      <div className="chips" role="group" aria-label="Filter kelengkapan">
        <button type="button" aria-pressed={props.scope === "partial"} onClick={() => props.onScope("partial")}>Terlewat sebagian ({filtered.partial})</button>
        <button type="button" aria-pressed={props.scope === "none"} onClick={() => props.onScope("none")}>Belum semua ({filtered.none})</button>
        <button type="button" aria-pressed={props.scope === "all"} onClick={() => props.onScope("all")}>Semua ({filtered.all})</button>
      </div>
      <label>Kelas
        <select aria-label="Filter kelas" value={className} onChange={(event) => props.onClass(event.target.value)}>
          <option value="">Semua kelas</option>
          {props.classes.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>
      <label>Pos
        <select aria-label="Filter pos" value={station} onChange={(event) => props.onStation(event.target.value)}>
          <option value="">Semua pos</option>
          {props.stations.map((code) => <option key={code} value={code}>{code}</option>)}
        </select>
      </label>
      {filtered.shown.length === 0 ? <p>Tidak ada siswa pada filter ini.</p> : (
        <ul>
          {filtered.shown.map((row) => (
            <li key={row.participant_no}>{row.class_name} · {row.participant_no} · {row.full_name}: {row.missing_stations.join(", ") || "—"}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
