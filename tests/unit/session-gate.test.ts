import { afterEach, describe, expect, it } from "vitest";
import { errorText } from "../../src/lib/api";
import {
  accessTokenForData,
  authGate,
  beginLogout,
  leaveImmediately,
  consumeReturn,
  createSessionGate,
  endLogoutRedirect,
  examEntryTarget,
  noteSignedOut,
  postLoginDestination,
  safeNext,
  subscribeSignOut,
  whenAccessToken,
  type GateSession,
  type KeyValue,
} from "../../src/lib/sessionGate";

afterEach(() => {
  endLogoutRedirect();
});

function memory(): KeyValue {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function paramsOf(loginTo: string): URLSearchParams {
  return new URL(loginTo, "http://local").searchParams;
}

const EXAM = "/kegiatan/evt/p/pid/umum";

function deferredAuth() {
  let emit: (event: string, session: GateSession | null) => void = () => {};
  const auth = {
    onAuthStateChange(callback: (event: string, session: GateSession | null) => void) {
      emit = callback;
      return { data: { subscription: { unsubscribe() {} } } };
    },
    async getSession() {
      return { data: { session: { access_token: "stored-before-init" } } };
    },
  };
  return { auth, emit: (event: string, session: GateSession | null) => emit(event, session) };
}

describe("exam route reload waits for the session", () => {
  it("does not call ensure_examination until INITIAL_SESSION, even if getSession already has a token", async () => {
    const calls: string[] = [];
    const { auth, emit } = deferredAuth();
    const gate = createSessionGate(auth);
    const pending = whenAccessToken(
      gate,
      async () => (await auth.getSession()).data.session?.access_token ?? null,
      async (token) => {
        calls.push(`ensure_examination:${token}`);
      },
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toEqual([]);
    expect(authGate(undefined, EXAM).status).toBe("loading");
    emit("INITIAL_SESSION", { access_token: "stored-before-init" });
    await expect(pending).resolves.toBe("sent");
    expect(calls).toEqual(["ensure_examination:stored-before-init"]);
    expect(authGate({ access_token: "stored-before-init" }, EXAM).status).toBe("ready");
  });

  it("sends a missing session to masuk and back to the same exam route", async () => {
    const calls: string[] = [];
    const { auth, emit } = deferredAuth();
    const gate = createSessionGate(auth);
    const pending = whenAccessToken(gate, async () => null, async () => {
      calls.push("ensure_examination");
    });
    emit("SIGNED_IN", { access_token: "too-early" });
    await Promise.resolve();
    expect(calls).toEqual([]);
    emit("INITIAL_SESSION", null);
    await expect(pending).resolves.toBe("blocked");
    expect(calls).toEqual([]);
    const storage = memory();
    const gateResult = authGate(null, EXAM, storage);
    expect(gateResult.status).toBe("anonymous");
    if (gateResult.status !== "anonymous") return;
    const params = paramsOf(gateResult.loginTo);
    expect(consumeReturn(params.get("next"), params.get("ticket"), storage)).toBe(EXAM);
    expect(safeNext("/kegiatan/evt/p/pid/umum")).toBe(EXAM);
    expect(safeNext("//evil.example")).toBeNull();
    expect(safeNext("https://evil.example/kegiatan")).toBeNull();
  });

  it("logout drops the previous return path and the previous participant", () => {
    const storage = memory();
    const first = authGate(null, EXAM, storage);
    expect(first.status).toBe("anonymous");
    if (first.status !== "anonymous") return;
    const stale = paramsOf(first.loginTo);
    let student: string | null = "K1-01";
    const stop = subscribeSignOut(() => {
      student = null;
    });
    beginLogout(storage);
    expect(student).toBeNull();
    expect(storage.getItem("si-rikkes.return-path")).toBeNull();
    expect(authGate(null, EXAM, storage)).toEqual({ status: "anonymous", loginTo: "/masuk" });
    expect(consumeReturn(stale.get("next"), stale.get("ticket"), storage)).toBeNull();
    const otherTab = memory();
    const again = authGate(null, EXAM, storage);
    expect(again.status).toBe("anonymous");
    if (again.status !== "anonymous") return;
    endLogoutRedirect();
    const restored = authGate(null, EXAM, storage);
    expect(restored.status).toBe("anonymous");
    if (restored.status !== "anonymous") return;
    const ticket = paramsOf(restored.loginTo).get("ticket");
    expect(consumeReturn(EXAM, ticket, otherTab)).toBeNull();
    expect(again.loginTo).toBe("/masuk");
    stop();
  });

  it("sends a petugas off another station's form and keeps their own", () => {
    expect(postLoginDestination(EXAM, { role: "petugas", stationCode: "tht" })).toBe("/kegiatan/evt/cari");
    expect(postLoginDestination(EXAM, { role: "petugas", stationCode: "umum" })).toBe(EXAM);
    expect(postLoginDestination(EXAM, { role: "verifikator", stationCode: null })).toBe(EXAM);
    expect(postLoginDestination(EXAM, null)).toBe("/kegiatan/evt/cari");
    expect(examEntryTarget("petugas", "tht", "evt", "umum")).toBe("/kegiatan/evt/cari");
    expect(examEntryTarget("petugas", "tht", "evt", "tht")).toBeNull();
    let student: string | null = "Nama siswa lama";
    const stop = subscribeSignOut(() => {
      student = null;
    });
    noteSignedOut(memory());
    expect(student).toBeNull();
    stop();
  });

  it("reuses the latched session and leaves only after local sign-out", async () => {
    const { auth, emit } = deferredAuth();
    const gate = createSessionGate(auth);
    let reads = 0;
    const pending = accessTokenForData(gate, async () => {
      reads += 1;
      return "from-storage";
    });
    emit("INITIAL_SESSION", { access_token: "stored-before-init" });
    await expect(pending).resolves.toBe("stored-before-init");
    expect(reads).toBe(0);
    const started = performance.now();
    for (let i = 0; i < 2000; i += 1) {
      await accessTokenForData(gate, async () => {
        reads += 1;
        return null;
      });
    }
    expect(performance.now() - started).toBeLessThan(200);
    expect(reads).toBe(0);
    const order: string[] = [];
    let release = () => {};
    const hang = new Promise<void>((resolve) => {
      release = resolve;
    });
    const leaving = leaveImmediately(() => order.push("navigate"), () => hang.then(() => order.push("signed-out")), memory());
    expect(order).toEqual([]);
    release();
    await leaving;
    expect(order).toEqual(["signed-out", "navigate"]);
  });

  it("says the session ended when the RPC is rejected as anonymous", () => {
    expect(errorText({ code: "42501", message: "permission denied for function ensure_examination", status: 401 })).toBe(
      "Sesi berakhir, silakan masuk lagi.",
    );
    expect(errorText({ code: "401", message: "JWT expired" })).toBe("Sesi berakhir, silakan masuk lagi.");
    expect(errorText({ code: "42501", message: "unauthenticated" })).toBe("Sesi berakhir, silakan masuk lagi.");
    expect(errorText({ code: "42501", message: "forbidden" })).toBe("Tidak ada izin.");
  });
});
