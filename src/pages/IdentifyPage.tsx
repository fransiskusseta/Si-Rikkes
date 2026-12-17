import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useOutletContext } from "react-router-dom";
import type { Membership } from "../App";
import { IdentityFollowUp } from "../components/IdentityFollowUp";
import { errorText, rpc } from "../lib/api";
import { petugasOpensOwnStation, searchRoster, type RosterMatch } from "../lib/identify";
import { examStatusLabel } from "../lib/report/labels";
import { readBootstrap, rosterReady } from "../lib/sessionCache";
import { supabase } from "../lib/supabase";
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

interface Hit {
  id: string;
  full_name: string;
  participant_no: string;
  event_classes: { name: string } | { name: string }[] | null;
}

type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };

export function IdentifyPage() {
  const { eventId, membership } = useOutletContext<{ eventId: string; membership: Membership }>();
  const location = useLocation();
  const directStation = petugasOpensOwnStation(membership.role, membership.stationCode) ? membership.stationCode : null;
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [statuses, setStatuses] = useState<Record<string, string>>({});
  const [picked, setPicked] = useState<Hit | null>(null);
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
    setHits([]);
    setPicked(null);
    setConfirmed(false);
    setMessage(null);
    setSearching(false);
    setCameraOn(false);
    lastScan.current = null;
  });

  function showMatches(rows: RosterMatch[]) {
    setHits(rows.map((row) => ({ id: row.id, full_name: row.full_name, participant_no: row.participant_no, event_classes: { name: row.class_name } })));
    setPicked(rows.length === 1 && !directStation ? {
      id: rows[0].id,
      full_name: rows[0].full_name,
      participant_no: rows[0].participant_no,
      event_classes: { name: rows[0].class_name },
    } : null);
    setMessage(rows.length === 0 ? "Tidak ditemukan pada kegiatan ini." : null);
  }

  async function searchValue(raw: string) {
    const seen = viewEpoch();
    setConfirmed(false);
    setHits([]);
    setPicked(null);
    const value = raw.trim();
    if (!value) {
      setMessage("Ketik nama atau nomor peserta.");
      return;
    }
    const hex = /^[0-9a-f]{32}$/i.test(value);
    setSearching(true);
    setMessage("Mencari…");
    try {
      if (hex) {
        const found = await rpc("find_participant", { p_event_id: eventId, p_query: value });
        if (viewEpoch() !== seen) return;
        if (found.error) setMessage(errorText(found.error));
        else if (!found.data) setMessage("Tidak ditemukan pada kegiatan ini.");
        else {
          const row = found.data as unknown as { id: string; full_name: string; participant_no: string; class_name: string };
          showMatches([{ id: row.id, full_name: row.full_name, participant_no: row.participant_no, class_name: row.class_name }]);
        }
        return;
      }
      const roster = readBootstrap(eventId)?.roster ?? [];
      if (!rosterReady(eventId)) {
        const found = await rpc("find_participant", { p_event_id: eventId, p_query: value });
        if (viewEpoch() !== seen) return;
        if (found.error) setMessage(errorText(found.error));
        else if (!found.data) setMessage("Tidak ditemukan pada kegiatan ini.");
        else {
          const row = found.data as unknown as { id: string; full_name: string; participant_no: string; class_name: string };
          showMatches([{ id: row.id, full_name: row.full_name, participant_no: row.participant_no, class_name: row.class_name }]);
        }
        return;
      }
      if (viewEpoch() !== seen) return;
      showMatches(searchRoster(roster.map((row) => ({
        id: row.id,
        full_name: row.full_name,
        participant_no: row.participant_no,
        class_name: row.class_name,
      })), value));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Pencarian gagal.");
    } finally {
      if (viewEpoch() === seen) setSearching(false);
    }
  }
  searchRef.current = searchValue;

  useEffect(() => {
    const ready = (location.state as { ready?: boolean } | null)?.ready;
    if (!ready) return;
    setHits([]);
    setPicked(null);
    setConfirmed(false);
    setQuery("");
    setMessage(null);
    setCameraOn(true);
    window.setTimeout(() => document.getElementById("nomor-peserta")?.focus(), 0);
  }, [location.key, location.state]);

  useEffect(() => {
    if (!directStation || hits.length === 0 || !supabase) {
      setStatuses({});
      return;
    }
    let cancelled = false;
    void supabase
      .from("examinations")
      .select("participant_id, status, outcome, event_stations!inner(code)")
      .eq("event_id", eventId)
      .eq("event_stations.code", directStation)
      .in("participant_id", hits.map((row) => row.id))
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          setStatuses({});
          return;
        }
        const next: Record<string, string> = {};
        for (const row of (data ?? []) as { participant_id: string; status: string; outcome: string | null }[]) {
          next[row.participant_id] = examStatusLabel(row.status, row.outcome);
        }
        setStatuses(next);
      });
    return () => { cancelled = true; };
  }, [directStation, eventId, hits]);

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

  const classOf = (row: Hit) => Array.isArray(row.event_classes) ? row.event_classes[0]?.name : row.event_classes?.name;

  return (
    <div className="card">
      <h2>Cari siswa</h2>
      <p>{directStation
        ? `Ketik nama atau nomor, atau pindai QR. Ketuk nama untuk membuka pos ${directStation}.`
        : "QR hanya berisi token acak. Konfirmasi nama dan kelas sebelum membuka formulir. Ketik nama atau nomor jika kamera tidak bisa dipakai."}</p>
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
        <label>Nama atau nomor peserta<input id="nomor-peserta" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Nama atau nomor peserta" /></label>
        <button type="submit" disabled={searching}>{searching ? "Mencari…" : "Cari"}</button>
      </form>
      {message && <p role={searching ? "status" : "alert"}>{message}</p>}
      {hits.length > 0 && (
        <ul>
          {hits.map((row) => {
            const detail = `Nomor ${row.participant_no} · Kelas ${classOf(row) ?? "—"}${directStation ? ` · ${statuses[row.id] ?? "Belum diperiksa"}` : ""}`;
            if (directStation) {
              return (
                <li key={row.id}>
                  <Link className="student-hit" to={`/kegiatan/${eventId}/p/${row.id}/${directStation}`} state={{ confirmed: true }}>
                    <strong>{row.full_name}</strong>
                    <span>{detail}</span>
                  </Link>
                </li>
              );
            }
            return (
              <li key={row.id}>
                <button type="button" className="student-hit" aria-pressed={picked?.id === row.id} onClick={() => { setPicked(row); setConfirmed(false); }}>
                  <strong>{row.full_name}</strong>
                  <span>{detail}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {picked && !directStation && (
        <div>
          <button type="button" onClick={() => setConfirmed(true)}>Identitas sesuai</button>
          {confirmed && (
            <IdentityFollowUp
              eventId={eventId}
              participantId={picked.id}
              role={membership.role}
              stationCode={membership.stationCode}
            />
          )}
        </div>
      )}
    </div>
  );
}
