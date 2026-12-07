import { describe, expect, it } from "vitest";
import { answerNextUserLookup, timedFetch } from "../../src/lib/perf";

describe("password grant user", () => {
  it("answers the next Auth user lookup without a network call", async () => {
    answerNextUserLookup({ id: "user-1", email: "petugas@example.com" });
    let calls = 0;
    const wrapped = timedFetch(async () => {
      calls += 1;
      return new Response("network");
    });
    const first = await wrapped("https://example.supabase.co/auth/v1/user", { method: "GET" });
    expect(calls).toBe(0);
    expect(await first.json()).toEqual({ id: "user-1", email: "petugas@example.com" });
    const second = await wrapped("https://example.supabase.co/auth/v1/user");
    expect(calls).toBe(1);
    expect(await second.text()).toBe("network");
  });
});
