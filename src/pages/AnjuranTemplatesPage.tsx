import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import type { Membership } from "../App";
import { errorText, rpc } from "../lib/api";
import { ANJURAN_DEFAULTS, STATIONS, type AnjuranOutcome, type AnjuranStation, type AnjuranTemplate } from "../lib/clinical/anjuran";

const OUTCOMES: AnjuranOutcome[] = ["normal", "kelainan"];
const STATION_LABEL: Record<AnjuranStation, string> = { umum: "Umum", gigi: "Gigi", tht: "THT", mata: "Mata" };

export function AnjuranTemplatesPage() {
  const { membership } = useOutletContext<{ eventId: string; membership: Membership }>();
  const [rows, setRows] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => {
    if (membership.role !== "admin") return;
    let live = true;
    void rpc<AnjuranTemplate[]>("list_anjuran_templates", {}).then((result) => {
      if (!live) return;
      const next: Record<string, string> = {};
      for (const station of STATIONS) {
        for (const outcome of OUTCOMES) next[`${station}:${outcome}`] = ANJURAN_DEFAULTS[station][outcome];
      }
      for (const row of result.data ?? []) next[`${row.station_code}:${row.outcome}`] = row.body;
      setRows(next);
      if (result.error) setMessage(errorText(result.error));
    });
    return () => { live = false; };
  }, [membership.role]);

  if (membership.role !== "admin") return <p>Hanya admin yang mengubah template anjuran.</p>;

  async function save(station: AnjuranStation, outcome: AnjuranOutcome) {
    const key = `${station}:${outcome}`;
    setSaving(key);
    const result = await rpc("set_anjuran_template", { p_station: station, p_outcome: outcome, p_body: rows[key] ?? "" });
    setSaving(null);
    setMessage(result.error ? errorText(result.error) : "Template tersimpan. Pemeriksaan yang sudah disimpan tidak berubah.");
  }

  return (
    <div className="card">
      <h2>Template anjuran</h2>
      <p className="muted">Satu kalimat untuk tiap pos dan hasil. Berlaku untuk seluruh aplikasi. Pemeriksaan yang sudah tersimpan menyimpan salinannya sendiri.</p>
      {STATIONS.map((station) => (
        <section key={station}>
          <h3>{STATION_LABEL[station]}</h3>
          {OUTCOMES.map((outcome) => {
            const key = `${station}:${outcome}`;
            return (
              <label key={key}>
                {outcome === "normal" ? "Normal" : "Ada kelainan"}
                <textarea maxLength={300} value={rows[key] ?? ""} onChange={(event) => setRows((current) => ({ ...current, [key]: event.target.value }))} />
                <button type="button" disabled={saving === key || !(rows[key] ?? "").trim()} onClick={() => void save(station, outcome)}>Simpan</button>
              </label>
            );
          })}
        </section>
      ))}
      {message && <p role="status">{message}</p>}
    </div>
  );
}
