import { useEffect, useRef, useState } from "react";
import { useOutletContext } from "react-router-dom";
import type { Membership } from "../App";
import { IdentityFollowUp } from "../components/IdentityFollowUp";
import { errorText } from "../lib/api";
import { supabase } from "../lib/supabase";

interface Hit {
  id: string;
  full_name: string;
  participant_no: string;
  event_classes: { name: string } | { name: string }[] | null;
}

export function IdentifyPage() {
  const { eventId, membership } = useOutletContext<{ eventId: string; membership: Membership }>();
  const [query, setQuery] = useState("");
  const [hit, setHit] = useState<Hit | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !("BarcodeDetector" in window)) return;
    let stop = false;
    const detector = new (window as unknown as { BarcodeDetector: new (opts: { formats: string[] }) => { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> } }).BarcodeDetector({ formats: ["qr_code"] });
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: "environment" } }).then((stream) => {
      video.srcObject = stream;
      void video.play();
      const tick = async () => {
        if (stop) return;
        const codes = await detector.detect(video).catch(() => []);
        if (codes[0]?.rawValue) setQuery(codes[0].rawValue.trim());
        requestAnimationFrame(() => void tick());
      };
      void tick();
    }).catch(() => setMessage("Kamera tidak tersedia. Gunakan nomor peserta."));
    return () => {
      stop = true;
      const stream = video.srcObject as MediaStream | null;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const className = Array.isArray(hit?.event_classes) ? hit?.event_classes[0]?.name : hit?.event_classes?.name;

  return (
    <div className="card">
      <h2>Cari siswa</h2>
      <p>QR hanya berisi token acak. Konfirmasi nama dan kelas sebelum membuka formulir.</p>
      {"BarcodeDetector" in window ? <video ref={videoRef} muted playsInline style={{ width: "100%", maxHeight: 220, background: "#111" }} /> : <p className="muted">Pemindaian kamera tidak tersedia di peramban ini. Ketik nomor peserta.</p>}
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          setConfirmed(false);
          setHit(null);
          const value = query.trim();
          const hex = /^[0-9a-f]{32}$/i.test(value);
          const no = /^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/.test(value);
          if (!hex && !no) {
            setMessage("Masukkan nomor peserta atau token QR yang valid.");
            return;
          }
          if (!supabase) {
            setMessage("Supabase belum dikonfigurasi.");
            return;
          }
          setSearching(true);
          setMessage("Mencari…");
          try {
            const request = supabase.from("participants").select("id, full_name, participant_no, event_classes(name)").eq("event_id", eventId);
            const { data, error } = hex
              ? await request.eq("qr_token", value.toLowerCase()).maybeSingle()
              : await request.eq("participant_no", value).maybeSingle();
            if (error) setMessage(errorText(error));
            else if (!data) setMessage("Tidak ditemukan pada kegiatan ini.");
            else {
              setHit(data as Hit);
              setMessage(null);
            }
          } catch (error) {
            setMessage(error instanceof Error ? error.message : "Pencarian gagal.");
          } finally {
            setSearching(false);
          }
        }}
      >
        <label>Nomor peserta atau token<input value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Nomor peserta" /></label>
        <button type="submit" disabled={searching}>{searching ? "Mencari…" : "Cari"}</button>
      </form>
      {message && <p role={searching ? "status" : "alert"}>{message}</p>}
      {hit && (
        <div>
          <p><strong>{hit.full_name}</strong><br />Nomor {hit.participant_no} · Kelas {className}</p>
          <button type="button" onClick={() => setConfirmed(true)}>Identitas sesuai</button>
          {confirmed && (
            <IdentityFollowUp
              eventId={eventId}
              participantId={hit.id}
              role={membership.role}
              stationCode={membership.stationCode}
            />
          )}
        </div>
      )}
    </div>
  );
}
