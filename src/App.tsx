import { useEffect, useState } from "react";
import { errorText, rpc } from "./lib/api";
import { readBootstrap, republishBootstrap, subscribeBootstrap, subscribeBootstrapRefresh, writeBootstrap, type EventBootstrap } from "./lib/sessionCache";
import { Link, NavLink, Navigate, Outlet, Route, Routes, useLocation, useNavigate, useParams } from "react-router-dom";
import type { Session } from "@supabase/supabase-js";
import { AccountsPage } from "./pages/AccountsPage";
import { AnjuranTemplatesPage } from "./pages/AnjuranTemplatesPage";
import { AggregatePage } from "./pages/AggregatePage";
import { ChangePasswordPage } from "./pages/ChangePasswordPage";
import { CardsPage } from "./pages/CardsPage";
import { DashboardPage } from "./pages/DashboardPage";
import { EventsPage } from "./pages/EventsPage";
import { ExamPage } from "./pages/ExamPage";
import { IdentifyPage } from "./pages/IdentifyPage";
import { ImportPage } from "./pages/ImportPage";
import { ForgotPasswordPage } from "./pages/ForgotPasswordPage";
import { LoginPage } from "./pages/LoginPage";
import { NewPasswordPage } from "./pages/NewPasswordPage";
import { ParticipantsPage } from "./pages/ParticipantsPage";
import { PrintPage } from "./pages/PrintPage";
import { StaffPage } from "./pages/StaffPage";
import { recoveryPending } from "./lib/passwordReset";
import { authGate, clearDeadStoredSession, isSessionFailure, leaveImmediately, reloadAtLogin, useClearOnSignOut, viewEpoch } from "./lib/sessionGate";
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
      <Route path="/lupa-password" element={<ForgotPasswordPage />} />
      <Route path="/pulihkan" element={<NewPasswordPage />} />
      <Route element={<RequireAuth />}>
        <Route path="/ganti-password" element={<ChangePasswordPage />} />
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
          <Route path="akun" element={<AccountsPage />} />
          <Route path="petugas" element={<StaffPage />} />
          <Route path="anjuran" element={<AnjuranTemplatesPage />} />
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
  // null = not checked yet. A stored session the server no longer accepts is cleared.
  const [storedDead, setStoredDead] = useState<boolean | null>(null);
  useEffect(() => {
    if (!supabase) {
      setStoredDead(false);
      return;
    }
    const client = supabase;
    let active = true;
    void clearDeadStoredSession(client.auth).then(
      (dead) => {
        if (!active) return;
        if (dead) {
          reloadAtLogin();
          return;
        }
        setStoredDead(false);
      },
      () => {
        if (active) setStoredDead(false);
      },
    );
    return () => {
      active = false;
    };
  }, []);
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
  if (gate.status === "loading" || storedDead === null) return <p className="card">Memeriksa sesi…</p>;
  if (recoveryPending()) return <Navigate to="/pulihkan" replace />;
  if (storedDead || gate.status === "anonymous") return <Navigate to={gate.status === "anonymous" ? gate.loginTo : "/masuk"} replace />;
  return <Outlet />;
}

function EventShell() {
  const { eventId } = useParams();
  const navigate = useNavigate();
  const [eventName, setEventName] = useState("");
  const [membership, setMembership] = useState<Membership | null>(null);
  const [missing, setMissing] = useState(false);
  const [sessionNote, setSessionNote] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  useClearOnSignOut(() => {
    setMembership(null);
    setEventName("");
    setMissing(false);
    setSessionNote(null);
  });

  useEffect(() => {
    if (!supabase || !eventId) return;
    const known = readBootstrap(eventId);
    if (known) {
      setEventName(known.event.name);
      setMembership({ role: known.membership.role, stationCode: known.membership.station_code });
      setMissing(false);
    }
    let cancelled = false;
    let request = 0;
    const refresh = async () => {
      const mine = ++request;
      const seen = viewEpoch();
      const result = await rpc<EventBootstrap>("event_bootstrap", { p_event_id: eventId });
      if (cancelled || mine !== request || viewEpoch() !== seen) return;
      if (result.error || !result.data?.membership) {
        if (readBootstrap(eventId)) {
          republishBootstrap();
          return;
        }
        if (result.error && isSessionFailure(result.error)) setSessionNote(errorText(result.error));
        else if (result.error?.message?.includes("forbidden") || result.error?.code === "42501") setMissing(true);
        else setSessionNote(errorText(result.error));
        return;
      }
      writeBootstrap(eventId, result.data);
      setEventName(result.data.event.name);
      setMembership({ role: result.data.membership.role, stationCode: result.data.membership.station_code });
      setMissing(false);
      setSessionNote(null);
    };
    void refresh();
    const unsubscribe = subscribeBootstrap(() => {
      if (!readBootstrap(eventId)) void refresh();
    });
    const unsubscribeRetry = subscribeBootstrapRefresh(() => { void refresh(); });
    return () => {
      cancelled = true;
      unsubscribe();
      unsubscribeRetry();
    };
  }, [eventId, retry]);

  if (sessionNote) {
    return (
      <p className="card" role="alert">
        {sessionNote}{" "}
        <button type="button" onClick={() => { setSessionNote(null); setRetry((value) => value + 1); }}>Coba lagi</button>
      </p>
    );
  }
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
          onClick={() => { void leaveImmediately((to) => navigate(to, { replace: true }), () => supabase?.auth.signOut({ scope: "local" }) ?? Promise.resolve()); }}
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
        {membership.role === "admin" && <NavLink to={`/kegiatan/${eventId}/akun`}>Kelola akun</NavLink>}
        {membership.role === "admin" && <NavLink to={`/kegiatan/${eventId}/petugas`}>Petugas</NavLink>}
        {membership.role === "admin" && <NavLink to={`/kegiatan/${eventId}/anjuran`}>Template anjuran</NavLink>}
        <NavLink to="/ganti-password">Ganti password saya</NavLink>
        <Link to="/kegiatan">Ganti kegiatan</Link>
      </nav>
      <main>
        <Outlet context={{ membership, eventId }} />
      </main>
    </>
  );
}
