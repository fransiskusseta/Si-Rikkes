import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import type { Membership } from "../App";
import { errorText } from "../lib/api";
import { clinicalFindingLabel } from "../lib/report/labels";
import { supabase } from "../lib/supabase";

export function AggregatePage() {
  const { eventId, membership } = useOutletContext<{ eventId: string; membership: Membership }>();
  const [csv, setCsv] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    supabase!.rpc("dashboard_aggregate", { p_event_id: eventId }).then(({ data, error }) => {
      if (error || !data) {
        setMessage(error ? errorText(error) : "Rekap gagal dimuat.");
        return;
      }
      const dash = data as {
        by_station: { code: string; selesai: number; belum: number; dalam_proses: number; tidak_dilakukan: number }[];
        findings: { station: string; code: string; numerator: number; denominator: number }[];
        by_class: { name: string; registered: number; complete: number }[];
      };
      const lines = ["bagian,kode,nilai,penyebut"];
      for (const row of dash.by_station) {
        lines.push(`pos,${row.code}_selesai,${row.selesai},`);
        lines.push(`pos,${row.code}_belum,${row.belum},`);
        lines.push(`pos,${row.code}_proses,${row.dalam_proses},`);
        lines.push(`pos,${row.code}_tidak_dilakukan,${row.tidak_dilakukan},`);
      }
      for (const row of dash.by_class) lines.push(`kelas,${row.name},${row.complete},${row.registered}`);
      for (const row of dash.findings) lines.push(`temuan,${row.station}:${clinicalFindingLabel(row.code)},${row.numerator},${row.denominator}`);
      setCsv(lines.join("\n"));
    });
  }, [eventId]);

  const canAggregate = ["admin", "koordinator", "verifikator"].includes(membership.role);

  return (
    <div className="card">
      <h2>Rekap tanpa nama</h2>
      <p className="muted">Berkas ini tidak memuat identitas siswa. Unduhan baru dimulai setelah server mencatat ekspor.</p>
      <pre>{csv || "Memuat…"}</pre>
      {canAggregate && (
        <button
          type="button"
          onClick={async () => {
            const { error } = await supabase!.rpc("record_export", { p_event_id: eventId, p_kind: "aggregate" });
            if (error) {
              setMessage(errorText(error));
              return;
            }
            const blob = new Blob([csv], { type: "text/csv" });
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            link.download = "rekap-si-rikkes.csv";
            link.click();
            URL.revokeObjectURL(url);
            setMessage("Ekspor agregat tercatat di server.");
          }}
        >
          Unduh CSV agregat
        </button>
      )}
      {message && <p>{message}</p>}
    </div>
  );
}
