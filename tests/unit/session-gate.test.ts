import { describe, expect, it } from "vitest";
import { errorText } from "../../src/lib/api";
import {
  authGate,
  createSessionGate,
  safeNext,
  whenAccessToken,
  type GateSession,
} from "../../src/lib/sessionGate";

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
    expect(authGate(null, EXAM)).toEqual({
      status: "anonymous",
      loginTo: "/masuk?next=%2Fkegiatan%2Fevt%2Fp%2Fpid%2Fumum",
    });
    expect(safeNext("/kegiatan/evt/p/pid/umum")).toBe(EXAM);
    expect(safeNext("//evil.example")).toBeNull();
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
