import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AccountsView } from "../../src/pages/AccountsPage";
import {
  MSG,
  handleAdminUsers,
  passwordIssue,
  randomPassword,
  type AccountRow,
  type AdminDeps,
} from "../../supabase/functions/admin-users/handler";

const eventId = "30cd5838-4d10-4f00-93ef-a2c61550e658";
const adminId = "11111111-1111-4111-8111-111111111111";
const staffId = "22222222-2222-4222-8222-222222222222";
const password = "Rahasia-petugas-1";

function deps(over: Partial<AdminDeps> = {}): AdminDeps & { deleted: string[]; audits: string[]; revoked: string[] } {
  const deleted: string[] = [];
  const audits: string[] = [];
  const revoked: string[] = [];
  return {
    deleted,
    audits,
    revoked,
    callerId: async () => adminId,
    callerRole: async () => "admin",
    listAccounts: async () => [],
    emailTaken: async () => false,
    usernameTaken: async () => false,
    createAuthUser: async () => ({ id: staffId }),
    deleteAuthUser: async (userId) => { deleted.push(userId); return { error: null }; },
    insertStaff: async () => ({ error: null }),
    updateRole: async () => ({ error: null, account: account() }),
    targetIsStaff: async () => true,
    setPassword: async () => ({ error: null }),
    revokeSessions: async (userId) => { revoked.push(userId); },
    audit: async (row) => { audits.push(`${row.action}:${row.targetId}`); },
    ...over,
  };
}

function account(over: Partial<AccountRow> = {}): AccountRow {
  return { user_id: staffId, full_name: "Sari", username: "sari.gigi", email: "sari@example.com", role: "petugas", station_code: "gigi", status: "active", ...over };
}

describe("admin user rules", () => {
  it("builds a strong password without Math.random", () => {
    const seen: number[] = [];
    const value = randomPassword(16, (size) => {
      seen.push(size);
      return Uint8Array.from({ length: size }, (_, index) => index + 3);
    });
    expect(value).toHaveLength(16);
    expect(value).toMatch(/[a-z]/);
    expect(value).toMatch(/[A-Z]/);
    expect(value).toMatch(/[0-9]/);
    expect(value).toMatch(/[!@#$%]/);
    expect(passwordIssue(value)).toBeNull();
    expect(passwordIssue("pendek")).toBe(MSG.passwordShort);
    expect(seen).toEqual([16, 16]);
  });

  it("refuses a non-admin and a missing session", async () => {
    const guest = deps({ callerRole: async () => "petugas" });
    const denied = await handleAdminUsers("jwt", { op: "list", event_id: eventId }, guest);
    expect(denied.status).toBe(403);
    expect(denied.body.error).toBe(MSG.forbidden);
    const anon = await handleAdminUsers(null, { op: "set_password", event_id: eventId, user_id: staffId, password }, deps());
    expect(anon.status).toBe(401);
  });

  it("stores a username and an internal email when no email is given", async () => {
    let createdEmail = "";
    const tools = deps({
      createAuthUser: async (email) => {
        createdEmail = email;
        return { id: staffId };
      },
    });
    const created = await handleAdminUsers("jwt", {
      op: "create_user", event_id: eventId, full_name: "Sari", username: "Sari.Gigi", email: " ", role: "petugas", station_code: "gigi", password,
    }, tools);
    expect(created.status).toBe(200);
    expect(createdEmail).toBe("sari.gigi@si-rikkes.local");
    expect(created.body.account).toMatchObject({ username: "sari.gigi", email: "sari.gigi@si-rikkes.local" });
    const taken = await handleAdminUsers("jwt", {
      op: "create_user", event_id: eventId, full_name: "Sari", username: "sari.gigi", role: "petugas", station_code: "gigi", password,
    }, deps({ usernameTaken: async () => true }));
    expect(taken).toMatchObject({ status: 409, body: { error: MSG.usernameTaken } });
  });

  it("creates a user, audits it, and deletes the auth user if the role insert fails", async () => {
    const ok = deps();
    const created = await handleAdminUsers("jwt", {
      op: "create_user", event_id: eventId, full_name: "Sari", email: "Sari@Example.com", role: "petugas", station_code: "gigi", password,
    }, ok);
    expect(created.status).toBe(200);
    expect(created.body.account).toMatchObject({ email: "sari@example.com", role: "petugas", station_code: "gigi" });
    expect(ok.audits).toEqual([`create_user:${staffId}`]);
    expect(JSON.stringify(ok.audits)).not.toContain(password);

    const rolled = deps({ insertStaff: async () => ({ error: "db" }) });
    const failed = await handleAdminUsers("jwt", {
      op: "create_user", event_id: eventId, full_name: "Sari", email: "sari@example.com", role: "gigi", station_code: "gigi", password,
    }, rolled);
    expect(failed.status).toBe(400);
    const duplicate = await handleAdminUsers("jwt", {
      op: "create_user", event_id: eventId, full_name: "Sari", email: "sari@example.com", role: "petugas", station_code: "gigi", password,
    }, deps({ emailTaken: async () => true }));
    expect(duplicate).toMatchObject({ status: 409, body: { error: MSG.duplicate } });
    const broken = deps({ insertStaff: async () => ({ error: "bad_station" }) });
    const missingPos = await handleAdminUsers("jwt", {
      op: "create_user", event_id: eventId, full_name: "Sari", email: "baru@example.com", role: "petugas", station_code: "lab", password,
    }, broken);
    expect(missingPos.status).toBe(400);
    expect(broken.deleted).toEqual([staffId]);
    expect(broken.audits).toEqual([]);
    const stuck = deps({
      insertStaff: async () => ({ error: "db" }),
      deleteAuthUser: async () => ({ error: "Database error deleting user" }),
    });
    const surfaced = await handleAdminUsers("jwt", {
      op: "create_user", event_id: eventId, full_name: "Sari", email: "macet@example.com", role: "registrasi", password,
    }, stuck);
    expect(surfaced.status).toBe(500);
    expect(String(surfaced.body.error)).toContain(MSG.rollbackFailed);
    expect(String(surfaced.body.error)).toContain("Database error deleting user");
    expect(String(surfaced.body.error)).not.toContain(password);
  });

  it("updates a role and refuses changing the caller's own role", async () => {
    const tools = deps();
    const updated = await handleAdminUsers("jwt", {
      op: "update_role", event_id: eventId, user_id: staffId, role: "verifikator",
    }, tools);
    expect(updated.status).toBe(200);
    expect(tools.audits).toEqual([`update_role:${staffId}`]);
    const self = await handleAdminUsers("jwt", {
      op: "update_role", event_id: eventId, user_id: adminId, role: "koordinator",
    }, deps());
    expect(self).toMatchObject({ status: 403, body: { error: MSG.selfRole } });
    const needsPos = await handleAdminUsers("jwt", {
      op: "update_role", event_id: eventId, user_id: staffId, role: "petugas",
    }, deps());
    expect(needsPos).toMatchObject({ status: 400, body: { error: MSG.stationRequired } });
  });

  it("sets a password for staff, revokes their sessions, and never audits the password", async () => {
    const tools = deps();
    const saved = await handleAdminUsers("jwt", { op: "set_password", event_id: eventId, user_id: staffId, password }, tools);
    expect(saved).toMatchObject({ status: 200, body: { message: MSG.savedPassword } });
    expect(tools.revoked).toEqual([staffId]);
    expect(tools.audits).toEqual([`set_password:${staffId}`]);
    expect(JSON.stringify(saved.body)).not.toContain(password);
    const own = deps();
    await handleAdminUsers("jwt", { op: "set_password", event_id: eventId, user_id: adminId, password }, own);
    expect(own.revoked).toEqual([]);
    const stranger = await handleAdminUsers("jwt", { op: "set_password", event_id: eventId, user_id: staffId, password }, deps({ targetIsStaff: async () => false }));
    expect(stranger).toMatchObject({ status: 404, body: { error: MSG.notFound } });
  });
});

describe("kelola akun screen", () => {
  it("lists staff and offers create, role, and password actions", () => {
    const html = renderToStaticMarkup(createElement(AccountsView, {
      rows: [account()],
      loaded: true,
      notice: MSG.savedPassword,
      adding: false,
      editing: null,
      passwordFor: null,
      eventId,
      onAdd: () => {},
      onCloseAdd: () => {},
      onEdit: () => {},
      onCloseEdit: () => {},
      onPassword: () => {},
      onClosePassword: () => {},
      onCreated: () => {},
      onUpdated: () => {},
      onPasswordSaved: () => {},
      onError: () => {},
    }));
    expect(html).toContain("Kelola akun");
    expect(html).toContain("Tambah akun");
    expect(html).toContain("Sari");
    expect(html).toContain("sari.gigi");
    expect(html).toContain("sari@example.com");
    expect(html).toContain("gigi");
    expect(html).toContain("Atur password baru");
    expect(html).toContain("Ubah peran/pos");
    expect(html).toContain(MSG.savedPassword);
    expect(html).toContain("langsung kepada petugas");
  });
});
