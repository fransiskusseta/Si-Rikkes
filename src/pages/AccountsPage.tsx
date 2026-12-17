import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import type { Membership } from "../App";
import { errorText, rpc } from "../lib/api";
import { callAdminUsers, type AccountRow } from "../lib/adminUsers";
import { MSG, STAFF_ROLES, USERNAME, internalEmail, passwordIssue, randomPassword, type StaffRole } from "../../supabase/functions/admin-users/handler";

const STATIONS = ["umum", "gigi", "tht", "mata"];

export function AccountsPage() {
  const { eventId, membership } = useOutletContext<{ eventId: string; membership: Membership }>();
  const [rows, setRows] = useState<AccountRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<AccountRow | null>(null);
  const [passwordFor, setPasswordFor] = useState<AccountRow | null>(null);

  useEffect(() => {
    if (membership.role !== "admin") return;
    let cancel = false;
    void rpc<AccountRow[]>("list_event_staff", { p_event_id: eventId }).then((result) => {
      if (cancel) return;
      if (result.error) setNotice(errorText(result.error));
      else setRows(result.data ?? []);
      setLoaded(true);
    });
    return () => { cancel = true; };
  }, [eventId, membership.role]);

  if (membership.role !== "admin") return <p>Hanya admin yang mengelola akun.</p>;

  return (
    <AccountsView
      rows={rows}
      loaded={loaded}
      notice={notice}
      adding={adding}
      editing={editing}
      passwordFor={passwordFor}
      onAdd={() => { setNotice(null); setAdding(true); }}
      onCloseAdd={() => setAdding(false)}
      onEdit={(row) => { setNotice(null); setEditing(row); }}
      onCloseEdit={() => setEditing(null)}
      onPassword={(row) => { setNotice(null); setPasswordFor(row); }}
      onClosePassword={() => setPasswordFor(null)}
      onCreated={(account) => {
        setRows((current) => [...current, account].sort((a, b) => a.full_name.localeCompare(b.full_name)));
        setAdding(false);
        setNotice(MSG.savedAccount);
      }}
      onUpdated={(account) => {
        setRows((current) => current.map((row) => row.user_id === account.user_id ? account : row));
        setEditing(null);
        setNotice(MSG.savedRole);
      }}
      onPasswordSaved={() => {
        setPasswordFor(null);
        setNotice(MSG.savedPassword);
      }}
      onError={(message) => setNotice(message)}
      eventId={eventId}
    />
  );
}

export function AccountsView(props: {
  rows: AccountRow[];
  loaded: boolean;
  notice: string | null;
  adding: boolean;
  editing: AccountRow | null;
  passwordFor: AccountRow | null;
  eventId: string;
  onAdd: () => void;
  onCloseAdd: () => void;
  onEdit: (row: AccountRow) => void;
  onCloseEdit: () => void;
  onPassword: (row: AccountRow) => void;
  onClosePassword: () => void;
  onCreated: (account: AccountRow) => void;
  onUpdated: (account: AccountRow) => void;
  onPasswordSaved: () => void;
  onError: (message: string) => void;
}) {
  return (
    <div className="card">
      <h2>Kelola akun</h2>
      <p className="muted">Sampaikan password langsung kepada petugas. Sistem tidak menyimpan password dan tidak mengirimkannya lewat email.</p>
      <button type="button" onClick={props.onAdd}>Tambah akun</button>
      {!props.loaded && <p role="status">Memuat akun…</p>}
      {props.loaded && props.rows.length === 0 && <p>Belum ada akun pada kegiatan ini.</p>}
      <ul>
        {props.rows.map((row) => (
          <li key={row.user_id}>
            <strong>{row.full_name || "Tanpa nama"}</strong> · {row.username || "—"} · {row.email} · {row.role}{row.station_code ? ` (${row.station_code})` : ""} · {row.status}
            <button type="button" className="secondary" onClick={() => props.onPassword(row)}>Atur password baru</button>
            <button type="button" className="secondary" onClick={() => props.onEdit(row)}>Ubah peran/pos</button>
          </li>
        ))}
      </ul>
      {props.notice && <p role="status">{props.notice}</p>}
      {props.adding && <CreateAccountForm eventId={props.eventId} onClose={props.onCloseAdd} onCreated={props.onCreated} onError={props.onError} />}
      {props.editing && <EditRoleForm eventId={props.eventId} account={props.editing} onClose={props.onCloseEdit} onUpdated={props.onUpdated} onError={props.onError} />}
      {props.passwordFor && <SetPasswordForm eventId={props.eventId} account={props.passwordFor} onClose={props.onClosePassword} onSaved={props.onPasswordSaved} onError={props.onError} />}
    </div>
  );
}

function usePasswordFields() {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  function fillRandom() {
    const next = randomPassword();
    setPassword(next);
    setConfirm(next);
  }
  return { password, setPassword, confirm, setConfirm, show, setShow, fillRandom };
}

function PasswordFields(props: ReturnType<typeof usePasswordFields>) {
  return (
    <>
      <label>Password baru
        <input aria-label="Password baru" type={props.show ? "text" : "password"} value={props.password} onChange={(event) => props.setPassword(event.target.value)} autoComplete="new-password" required />
      </label>
      <label>Konfirmasi password
        <input aria-label="Konfirmasi password" type={props.show ? "text" : "password"} value={props.confirm} onChange={(event) => props.setConfirm(event.target.value)} autoComplete="new-password" required />
      </label>
      <button type="button" className="secondary" aria-pressed={props.show} onClick={() => props.setShow((value) => !value)}>{props.show ? "Sembunyikan" : "Tampilkan"}</button>
      <button type="button" className="secondary" onClick={props.fillRandom}>Buat acak</button>
    </>
  );
}

function CreateAccountForm(props: { eventId: string; onClose: () => void; onCreated: (account: AccountRow) => void; onError: (message: string) => void }) {
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<StaffRole>("petugas");
  const [station, setStation] = useState("umum");
  const fields = usePasswordFields();
  const [busy, setBusy] = useState(false);
  return (
    <form className="card" role="dialog" aria-label="Tambah akun" onSubmit={async (event) => {
      event.preventDefault();
      if (fields.password !== fields.confirm) {
        props.onError("Password dan konfirmasi belum sama.");
        return;
      }
      const issue = passwordIssue(fields.password);
      if (issue) {
        props.onError(issue);
        return;
      }
      const name = username.trim().toLowerCase();
      if (!USERNAME.test(name)) {
        props.onError(MSG.username);
        return;
      }
      const address = email.trim().toLowerCase() || internalEmail(name);
      setBusy(true);
      const result = await callAdminUsers({
        op: "create_user",
        event_id: props.eventId,
        full_name: fullName,
        username: name,
        email: address,
        role,
        station_code: role === "petugas" ? station : null,
        password: fields.password,
      });
      if (!result.body.ok || !result.body.account) {
        setBusy(false);
        props.onError(result.body.error ?? MSG.rolledBack);
        return;
      }
      const named = await rpc("set_staff_username", { p_user_id: result.body.account.user_id, p_username: name });
      setBusy(false);
      props.onCreated({ ...result.body.account, username: name, email: address });
      if (named.error) props.onError(errorText(named.error));
    }}>
      <h3>Tambah akun</h3>
      <label>Nama<input aria-label="Nama" value={fullName} onChange={(event) => setFullName(event.target.value)} required minLength={2} /></label>
      <label>Nama pengguna<input aria-label="Nama pengguna" value={username} onChange={(event) => setUsername(event.target.value)} required autoCapitalize="none" /></label>
      <label>Email (opsional)<input aria-label="Email akun" type="text" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
      <RoleFields role={role} station={station} onRole={setRole} onStation={setStation} />
      <PasswordFields {...fields} />
      <p className="muted">Tidak ada email undangan. Berikan password ini langsung kepada pemilik akun.</p>
      <button type="submit" disabled={busy}>Simpan akun</button>
      <button type="button" className="secondary" onClick={props.onClose}>Batal</button>
    </form>
  );
}

function EditRoleForm(props: { eventId: string; account: AccountRow; onClose: () => void; onUpdated: (account: AccountRow) => void; onError: (message: string) => void }) {
  const [role, setRole] = useState<StaffRole>(props.account.role);
  const [station, setStation] = useState(props.account.station_code ?? "umum");
  const [busy, setBusy] = useState(false);
  return (
    <form className="card" role="dialog" aria-label="Ubah peran" onSubmit={async (event) => {
      event.preventDefault();
      setBusy(true);
      const result = await callAdminUsers({
        op: "update_role",
        event_id: props.eventId,
        user_id: props.account.user_id,
        role,
        station_code: role === "petugas" ? station : null,
      });
      setBusy(false);
      if (!result.body.ok || !result.body.account) {
        props.onError(result.body.error ?? MSG.badRequest);
        return;
      }
      props.onUpdated(result.body.account);
    }}>
      <h3>Ubah peran/pos</h3>
      <p>{props.account.full_name} · {props.account.email}</p>
      <RoleFields role={role} station={station} onRole={setRole} onStation={setStation} />
      <button type="submit" disabled={busy}>Simpan peran</button>
      <button type="button" className="secondary" onClick={props.onClose}>Batal</button>
    </form>
  );
}

export function SetPasswordForm(props: { eventId: string; account: AccountRow; onClose: () => void; onSaved: () => void; onError: (message: string) => void }) {
  const fields = usePasswordFields();
  const [busy, setBusy] = useState(false);
  return (
    <form className="card" role="dialog" aria-label="Atur password baru" onSubmit={async (event) => {
      event.preventDefault();
      if (fields.password !== fields.confirm) {
        props.onError("Password dan konfirmasi belum sama.");
        return;
      }
      const issue = passwordIssue(fields.password);
      if (issue) {
        props.onError(issue);
        return;
      }
      setBusy(true);
      const result = await callAdminUsers({
        op: "set_password",
        event_id: props.eventId,
        user_id: props.account.user_id,
        password: fields.password,
      });
      setBusy(false);
      if (!result.body.ok) {
        props.onError(result.body.error ?? MSG.badRequest);
        return;
      }
      props.onSaved();
    }}>
      <h3>Atur password baru</h3>
      <p>{props.account.full_name} · {props.account.email}</p>
      <PasswordFields {...fields} />
      <p className="muted">Sampaikan password ini langsung kepada petugas. Password lama tidak bisa dibaca.</p>
      <button type="submit" disabled={busy}>Simpan password</button>
      <button type="button" className="secondary" onClick={props.onClose}>Batal</button>
    </form>
  );
}

function RoleFields(props: { role: StaffRole; station: string; onRole: (role: StaffRole) => void; onStation: (station: string) => void }) {
  return (
    <>
      <label>Peran
        <select aria-label="Peran" value={props.role} onChange={(event) => props.onRole(event.target.value as StaffRole)}>
          {STAFF_ROLES.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
      </label>
      {props.role === "petugas" && (
        <label>Pos
          <select aria-label="Pos" value={props.station} onChange={(event) => props.onStation(event.target.value)}>
            {STATIONS.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
      )}
    </>
  );
}
