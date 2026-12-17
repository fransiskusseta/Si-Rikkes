import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import type { Membership } from "../App";
import { errorText } from "../lib/api";
import { validateImport, type ImportPreview } from "../lib/import/csv";
import { supabase } from "../lib/supabase";

export function ImportPage() {
  const { eventId, membership } = useOutletContext<{ eventId: string; membership: Membership }>();
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [classes, setClasses] = useState<string[]>([]);
  const [groups, setGroups] = useState<string[]>([]);
  const [existing, setExisting] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [className, setClassName] = useState("");
  const [sortOrder, setSortOrder] = useState(1);

  async function reload() {
    const [classRows, groupRows, people] = await Promise.all([
      supabase!.from("event_classes").select("name, sort_order").eq("event_id", eventId),
      supabase!.from("event_groups").select("code").eq("event_id", eventId),
      supabase!.from("participants").select("participant_no").eq("event_id", eventId),
    ]);
    setClasses((classRows.data ?? []).map((row) => row.name as string));
    setGroups((groupRows.data ?? []).map((row) => row.code as string));
    setExisting((people.data ?? []).map((row) => row.participant_no as string));
    setSortOrder((classRows.data?.length ?? 0) + 1);
  }

  useEffect(() => { void reload(); }, [eventId]);

  if (membership.role !== "admin") return <p>Hanya admin kegiatan yang mengimpor daftar.</p>;

  return (
    <>
      <form
        className="card"
        onSubmit={async (event) => {
          event.preventDefault();
          const { error } = await supabase!.rpc("add_class", { p_event_id: eventId, p_name: className, p_sort: sortOrder });
          if (error) setMessage(errorText(error));
          else {
            setMessage("Kelas tersimpan.");
            setClassName("");
            await reload();
          }
        }}
      >
        <h2>Kelas</h2>
        <p>Kelas saat ini: {classes.join(", ") || "belum ada"}.</p>
        <label>Nama kelas<input value={className} onChange={(event) => setClassName(event.target.value)} required /></label>
        <label>Urutan<input type="number" value={sortOrder} onChange={(event) => setSortOrder(Number(event.target.value))} /></label>
        <button type="submit">Tambah kelas</button>
      </form>
      <div className="card">
        <h2>Impor CSV</h2>
        <p>Kolom wajib: nama, kelas, nomor_peserta, kelompok, jenis_kelamin (L atau P), tanggal_lahir (YYYY-MM-DD). Pratinjau tidak menulis apa pun sebelum tombol simpan.</p>
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            const text = await file.text();
            setPreview(validateImport(text, {
              existingNos: new Set(existing),
              classes: new Set(classes),
              groups: new Set(groups),
              today: new Date().toISOString().slice(0, 10),
            }));
            setMessage(null);
          }}
        />
        {preview && (
          <>
            <p>{preview.valid.length} baris lolos, {preview.errors.length} masalah, dari {preview.totalDataRows} baris.</p>
            <ul>{preview.errors.slice(0, 30).map((issue, index) => <li key={`${issue.line}-${index}`}>Baris {issue.line}: {issue.message}</li>)}</ul>
            <button
              type="button"
              disabled={preview.errors.length > 0 || preview.valid.length === 0}
              onClick={async () => {
                const { data, error } = await supabase!.rpc("commit_participant_import", {
                  p_event_id: eventId,
                  p_rows: preview.valid.map((row) => ({
                    line: row.line,
                    full_name: row.fullName,
                    class_name: row.className,
                    participant_no: row.participantNo,
                    group_code: row.groupCode,
                    sex: row.sex,
                    birth_date: row.birthDate,
                  })),
                });
                if (error) {
                  setMessage(errorText(error));
                  return;
                }
                const result = data as { ok: boolean; inserted?: number; errors?: { message: string }[] };
                if (!result.ok) setMessage(result.errors?.map((issue) => issue.message).join(" ") || "Impor ditolak server.");
                else {
                  setMessage(`${result.inserted} siswa tersimpan di server. QR dibuat di server dan tidak memuat nama.`);
                  setPreview(null);
                  await reload();
                }
              }}
            >
              Simpan impor
            </button>
          </>
        )}
        {message && <p>{message}</p>}
      </div>
    </>
  );
}
