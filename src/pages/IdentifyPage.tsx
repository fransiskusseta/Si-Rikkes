import { useEffect, useRef, useState } from "react";
import { useOutletContext } from "react-router-dom";
import type { Membership } from "../App";
import { IdentityFollowUp } from "../components/IdentityFollowUp";
import { authToken, errorText, rpc } from "../lib/api";
import { findCachedStudent, rosterPromise } from "../lib/sessionCache";
import { useClearOnSignOut, viewEpoch } from "../lib/sessionGate";
import {
  cameraErrorMessage,
  decodeQrImage,
  frameSize,
  hasNativeBarcodeDetector,
  isParticipantQrToken,
  SCAN_INTERVAL_MS,
  shouldAcceptToken,
} from "../lib/qrScan";
import { supabase } from "../lib/supabase";

interface Hit {
  id: string;
  full_name: string;
  participant_no: string;
  event_classes: { name: string } | { name: string }[] | null;
}

type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };

export function IdentifyPage() {
  const { eventId, membership } = useOutletContext<{ eventId: string; membership: Membership }>();
  const [query, setQuery] = useState("");
  const [hit, setHit] = useState<Hit | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const searchRef = useRef<(raw: string) => Promise<void>>(async () => {});
  const lastScan = useRef<{ token: string; at: number } | null>(null);
  useClearOnSignOut(() => {
    setQuery("");
    setHit(null);
    setConfirmed(false);
    setMessage(null);
    setSearching(false);
    setCameraOn(false);
    lastScan.current = null;
  });

  async function searchValue(raw: string) {
    const seen = viewEpoch();
    setConfirmed(false);
    setHit(null);
    const value = raw.trim();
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
    const token = await authToken();
    if (!token) {
      setMessage(errorText({ code: "401", message: "session_missing" }));
      return;
    }
    setSearching(true);
    setMessage("Mencari…");
    try {
      const roster = await rosterPromise(eventId);
      const cached = roster ? findCachedStudent(eventId, value) : undefined;
      if (roster && !cached) {
        if (viewEpoch() !== seen) return;
        setMessage("Tidak ditemukan pada kegiatan ini.");
        return;
      }
      if (cached) {
        if (viewEpoch() !== seen) return;
        setHit({ id: cached.id, full_name: cached.fullName, participant_no: cached.participantNo, event_classes: { name: cached.className } });
        setMessage(null);
        return;
      }
      const found = await rpc("find_participant", { p_event_id: eventId, p_query: value });
      if (viewEpoch() !== seen) return;
      if (found.error) setMessage(errorText(found.error));
      else if (!found.data) setMessage("Tidak ditemukan pada kegiatan ini.");
      else {
        const row = found.data as unknown as { id: string; full_name: string; participant_no: string; class_name: string };
        setHit({ id: row.id, full_name: row.full_name, participant_no: row.participant_no, event_classes: { name: row.class_name } });
        setMessage(null);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Pencarian gagal.");
    } finally {
      if (viewEpoch() === seen) setSearching(false);
    }
  }
  searchRef.current = searchValue;

  useEffect(() => {
    if (!cameraOn) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    let stopped = false;
    let timer = 0;
    let stream: MediaStream | null = null;
    const native = hasNativeBarcodeDetector();
    const detector: Detector | null = native
      ? new (window as unknown as { BarcodeDetector: new (opts: { formats: string[] }) => Detector }).BarcodeDetector({ formats: ["qr_code"] })
      : null;

    const stopTracks = () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
      stream = null;
      video.srcObject = null;
    };

    const readFrame = async () => {
      if (stopped) return;
      if (video.readyState >= 2) {
        let text: string | null = null;
        if (detector) {
          const codes = await detector.detect(video).catch(() => []);
          text = codes[0]?.rawValue?.trim() ?? null;
        } else {
          const size = frameSize(video.videoWidth, video.videoHeight);
          if (size.width > 0) {
            canvas.width = size.width;
            canvas.height = size.height;
            const context = canvas.getContext("2d", { willReadFrequently: true });
            if (context) {
              context.drawImage(video, 0, 0, size.width, size.height);
              const pixels = context.getImageData(0, 0, size.width, size.height);
              text = decodeQrImage(pixels.data, pixels.width, pixels.height);
            }
          }
        }
        if (text && isParticipantQrToken(text) && shouldAcceptToken(text, lastScan.current, Date.now())) {
          const token = text.trim().toLowerCase();
          lastScan.current = { token, at: Date.now() };
          stopTracks();
          setCameraOn(false);
          setQuery(token);
          try {
            navigator.vibrate?.(80);
          } catch {
            /* vibration is optional */
          }
          void searchRef.current(token);
          return;
        }
        if (text && !isParticipantQrToken(text)) {
          setMessage("QR terbaca, tetapi isinya bukan token peserta. Ketik nomor peserta.");
        }
      }
      timer = window.setTimeout(() => void readFrame(), SCAN_INTERVAL_MS);
    };

    (async () => {
      if (!window.isSecureContext) {
        setMessage(cameraErrorMessage(null, false));
        setCameraOn(false);
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        setMessage("Peramban ini tidak menyediakan kamera. Ketik nomor peserta.");
        setCameraOn(false);
        return;
      }
      try {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        } catch (error) {
          if (error instanceof Error && error.name === "OverconstrainedError") {
            stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          } else {
            throw error;
          }
        }
        if (stopped) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        video.srcObject = stream;
        video.muted = true;
        video.playsInline = true;
        await video.play();
        timer = window.setTimeout(() => void readFrame(), SCAN_INTERVAL_MS);
      } catch (error) {
        stopTracks();
        setCameraOn(false);
        setMessage(cameraErrorMessage(error, window.isSecureContext));
      }
    })();

    return () => {
      stopTracks();
    };
  }, [cameraOn]);

  const className = Array.isArray(hit?.event_classes) ? hit?.event_classes[0]?.name : hit?.event_classes?.name;

  return (
    <div className="card">
      <h2>Cari siswa</h2>
      <p>QR hanya berisi token acak. Konfirmasi nama dan kelas sebelum membuka formulir. Ketik nomor jika kamera tidak bisa dipakai.</p>
      <div className="row">
        {!cameraOn ? (
          <button type="button" onClick={() => { setMessage(null); setCameraOn(true); }}>Mulai pindai</button>
        ) : (
          <button type="button" className="secondary" onClick={() => setCameraOn(false)}>Hentikan</button>
        )}
      </div>
      <video
        ref={videoRef}
        muted
        autoPlay
        playsInline
        style={{ width: cameraOn ? "100%" : 0, maxHeight: cameraOn ? 240 : 0, background: "#111" }}
      />
      <canvas ref={canvasRef} hidden />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void searchValue(query);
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
