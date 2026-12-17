import { describe, expect, it } from "vitest";
import { clearDeadStoredSession, clearSupabaseStorage, isDeadSessionError, leaveImmediately } from "../../src/lib/sessionGate";

function fakeStore(initial: Record<string, string>) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    get length() {
      return map.size;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(name: string) {
      map.delete(name);
    },
  };
}

describe("dead stored session", () => {
  it("recognises the server answers that mean the session is gone", () => {
    expect(isDeadSessionError({ name: "AuthSessionMissingError", status: 400, message: "Auth session missing!" })).toBe(true);
    expect(isDeadSessionError({ name: "AuthApiError", status: 403, message: "Session from session_id claim in JWT does not exist" })).toBe(true);
    expect(isDeadSessionError({ name: "AuthApiError", status: 401, message: "invalid claim: missing sub claim" })).toBe(true);
    expect(isDeadSessionError({ name: "AuthApiError", status: 403, message: "User from sub claim in JWT does not exist" })).toBe(true);
    expect(isDeadSessionError({ status: 404, message: "User not found" })).toBe(true);
  });

  it("does not sign out on network or server failures", () => {
    expect(isDeadSessionError({ name: "AuthRetryableFetchError", status: 0, message: "Failed to fetch" })).toBe(false);
    expect(isDeadSessionError({ name: "AuthRetryableFetchError", status: 503, message: "unavailable" })).toBe(false);
    expect(isDeadSessionError(null)).toBe(false);
  });

  it("clears a stored session that getUser rejects as dead", async () => {
    let cleared = false;
    const dead = await clearDeadStoredSession({
      getSession: async () => ({ data: { session: { access_token: "t" } } }),
      getUser: async () => ({ data: { user: null }, error: { name: "AuthSessionMissingError", status: 400, message: "Auth session missing!" } }),
    }, null);
    cleared = dead;
    expect(cleared).toBe(true);
  });

  it("keeps a stored session when the server is unreachable", async () => {
    const dead = await clearDeadStoredSession({
      getSession: async () => ({ data: { session: { access_token: "t" } } }),
      getUser: async () => ({ data: { user: null }, error: { name: "AuthRetryableFetchError", status: 0, message: "Failed to fetch" } }),
    }, null);
    expect(dead).toBe(false);
  });

  it("removes only sb- keys", () => {
    const store = fakeStore({ "sb-x-auth-token": "1", "sb-x-auth-token-code-verifier": "2", "si-rikkes.return-path": "3" });
    clearSupabaseStorage([store]);
    expect([...store.map.keys()]).toEqual(["si-rikkes.return-path"]);
  });

  it("Keluar still leaves when signOut rejects or hangs", async () => {
    const order: string[] = [];
    await leaveImmediately(() => order.push("navigate"), () => Promise.reject(new Error("boom")), null, null);
    expect(order).toEqual(["navigate"]);
    const reloads: string[] = [];
    await leaveImmediately(() => order.push("navigate2"), async () => ({ error: { name: "AuthSessionMissingError" } }), null, () => reloads.push("reload"));
    expect(reloads).toEqual(["reload"]);
    expect(order).toEqual(["navigate"]);
  });
});
