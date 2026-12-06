import { useEffect, useState } from "react";
import { authToken, errorText, userIdFromAccessToken } from "./lib/api";
import { timed } from "./lib/perf";
import { cachedEvent, rememberEvent, rememberRoster, trackRosterLoad, type RosterStudent } from "./lib/sessionCache";
import { Link, NavLink, Navigate, Outlet, Route, Routes, useLocation, useNavigate, useParams } from "react-router-dom";
import type { Session } from "@supabase/supabase-js";
import { AggregatePage } from "./pages/AggregatePage";
import { CardsPage } from "./pages/CardsPage";
import { DashboardPage } from "./pages/DashboardPage";
import { EventsPage } from "./pages/EventsPage";
import { ExamPage } from "./pages/ExamPage";
import { IdentifyPage } from "./pages/IdentifyPage";
import { ImportPage } from "./pages/ImportPage";
import { LoginPage } from "./pages/LoginPage";
import { ParticipantsPage } from "./pages/ParticipantsPage";
import { PrintPage } from "./pages/PrintPage";
import { StaffPage } from "./pages/StaffPage";
import { authGate, isSessionFailure, leaveImmediately, useClearOnSignOut, viewEpoch } from "./lib/sessionGate";
import { supabase } from "./lib/supabase";

export interface Membership {
  role: string;
  stationCode: string | null;
}

export function App() {
  return (
    <Routes>
      <Route path="/" element={<LoginPage />} />
      <Route path="/masuk" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route path="/kegiatan" element={<EventsPage />} />
        <Route path="/kegiatan/:eventId" element={<EventShell />}>
          <Route index element={<DashboardPage />} />
          <Route path="peserta" element={<ParticipantsPage />} />
          <Route path="impor" element={<ImportPage />} />
          <Route path="cari" element={<IdentifyPage />} />
          <Route path="kartu" element={<CardsPage />} />
          <Route path="p/:participantId/:station" element={<ExamPage />} />
          <Route path="cetak" element={<PrintPage />} />
          <Route path="rekap" element={<AggregatePage />} />
          <Route path="petugas" element={<StaffPage />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

function NotFound() {
  return (
    <main className="card">
      <h1>Halaman tidak ditemukan</h1>
      <p>Alamat ini tidak ada di SI-RIKKES.</p>
      <p><Link to="/">Ke halaman masuk</Link> · <Link to="/kegiatan">Ke daftar kegiatan</Link></p>
    </main>
  );
}

function RequireAuth() {
  const location = useLocation();
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    if (!supabase) {
      setSession(null);
      return;
    }
    let active = true;
    let opened = false;
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      if (!active) return;
      if (!opened) {
        if (event !== "INITIAL_SESSION") return;
        opened = true;
        setSession(next);
        return;
      }
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "TOKEN_REFRESHED" || event === "USER_UPDATED" || event === "INITIAL_SESSION") {
        setSession(next);
      }
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);
  const gate = authGate(session, `${location.pathname}${location.search}`);
  if (gate.status === "loading") return <p className="card">Memeriksa sesi…</p>;
  if (gate.status === "anonymous") return <Navigate to={gate.loginTo} replace />;
  return <Outlet />;
}

function EventShell() {
  const { eventId } = useParams();
  const navigate = useNavigate();
  const [eventName, setEventName] = useState("");
  const [membership, setMembership] = useState<Membership | null>(null);
  const [missing, setMissing] = useState(false);
  const [sessionNote, setSessionNote] = useState<string | null>(null);
  useClearOnSignOut(() => {
    setMembership(null);
    setEventName("");
    setMissing(false);
    setSessionNote(null);
  });

  useEffect(() => {
    const client = supabase;
    if (!client || !eventId) return;
    const known = cachedEvent(eventId);
    if (known) {
      setEventName(known.name);
      setMembership(known.membership);
      setMissing(false);
      return;
    }
    let cancelled = false;
    (async () => {
      const seen = viewEpoch();
      const token = await authToken();
      if (cancelled || viewEpoch() !== seen) return;
      if (!token) {
        if (!cancelled) setSessionNote("Sesi berakhir, silakan masuk lagi.");
        return;
      }
      const userId = userIdFromAccessToken(token);
      if (!userId) {
        if (!cancelled) setSessionNote("Sesi berakhir, silakan masuk lagi.");
        return;
      }
      const rosterPromise = trackRosterLoad(eventId, timed("select roster", async () => {
        const roster = await client.from("participants").select("id, full_name, participant_no, qr_token, sex, birth_date, event_classes(name)").eq("event_id", eventId).setHeader("Authorization", `Bearer ${token}`);
        if (roster.error || !roster.data) return [];
        return roster.data.map((row) => {
          const klass = row.event_classes as { name: string } | { name: string }[] | null;
          const className = Array.isArray(klass) ? klass[0]?.name ?? "" : klass?.name ?? "";
          return {
            id: String(row.id),
            fullName: String(row.full_name),
            participantNo: String(row.participant_no),
            className,
            sex: (row.sex as string | null) ?? null,
            birthDate: (row.birth_date as string | null) ?? null,
            qrToken: String(row.qr_token),
          } satisfies RosterStudent;
        });
      }));
      const [eventResult, memberResult] = await Promise.all([
        timed("select event", () => client.from("events").select("name, event_date").eq("id", eventId).setHeader("Authorization", `Bearer ${token}`).maybeSingle()),
        timed("select membership", () => client
          .from("event_memberships")
          .select("role, event_stations(code)")
          .eq("event_id", eventId)
          .eq("user_id", userId)
          .eq("status", "active")
          .setHeader("Authorization", `Bearer ${token}`)
          .maybeSingle()),
        rosterPromise,
      ]);
      if (cancelled || viewEpoch() !== seen) return;
      const failure = [eventResult.error, memberResult.error].find((item) => item && isSessionFailure(item));
      if (failure) {
        setSessionNote(errorText(failure));
        return;
      }
      if (!memberResult.data) {
        setMissing(true);
        return;
      }
      const station = memberResult.data.event_stations as { code: string } | { code: string }[] | null;
      const stationCode = Array.isArray(station) ? station[0]?.code ?? null : station?.code ?? null;
      const membership = { role: memberResult.data.role as string, stationCode };
      const name = eventResult.data?.name ?? "Kegiatan";
      rememberEvent(eventId, { name, eventDate: (eventResult.data?.event_date as string | null) ?? null, membership });
      const roster = await rosterPromise;
      rememberRoster(eventId, roster);
      setEventName(name);
      setMembership(membership);
    })();
    return () => {
      cancelled = true;
    };
  }, [eventId]);

  if (sessionNote) return <p className="card" role="alert">{sessionNote}</p>;
  if (missing) return <p className="card">Anda tidak punya akses ke kegiatan ini.</p>;
  if (!membership || !eventId) return <p className="card">Memuat kegiatan…</p>;

  return (
    <>
      <header className="app-header">
        <div>
          <strong>SI-RIKKES</strong>
          <div>{eventName}</div>
        </div>
        <button
          type="button"
          className="secondary"
          onClick={() => leaveImmediately((to) => navigate(to, { replace: true }), () => supabase?.auth.signOut() ?? Promise.resolve())}
        >
          Keluar
        </button>
      </header>
      <nav className="app-nav">
        <NavLink to={`/kegiatan/${eventId}`} end>Progres</NavLink>
        <NavLink to={`/kegiatan/${eventId}/cari`}>Cari siswa</NavLink>
        {membership.role !== "koordinator" && <NavLink to={`/kegiatan/${eventId}/peserta`}>Daftar</NavLink>}
        {membership.role === "admin" && <NavLink to={`/kegiatan/${eventId}/impor`}>Impor</NavLink>}
        {(membership.role === "admin" || membership.role === "registrasi") && <NavLink to={`/kegiatan/${eventId}/kartu`}>Kartu QR</NavLink>}
        {(membership.role === "admin" || membership.role === "petugas_cetak" || membership.role === "verifikator") && (
          <NavLink to={`/kegiatan/${eventId}/cetak`}>Cetak</NavLink>
        )}
        <NavLink to={`/kegiatan/${eventId}/rekap`}>Rekap</NavLink>
        {membership.role === "admin" && <NavLink to={`/kegiatan/${eventId}/petugas`}>Petugas</NavLink>}
        <Link to="/kegiatan">Ganti kegiatan</Link>
      </nav>
      <main>
        <Outlet context={{ membership, eventId }} />
      </main>
    </>
  );
}
