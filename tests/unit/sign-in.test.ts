import { describe, expect, it } from "vitest";
import { LOGIN_FAILED, loginSessionIsNew, loginTarget } from "../../src/lib/signIn";

describe("login identifier", () => {
  it("keeps an email and uses a resolved username", () => {
    expect(loginTarget("  Seta.Fransiskus@gmail.com ", null)).toBe("Seta.Fransiskus@gmail.com");
    expect(loginTarget("umum", "seta.fransiskus+umum@gmail.com")).toBe("seta.fransiskus+umum@gmail.com");
    expect(loginTarget("tidak-ada", null)).toBeNull();
    expect(loginTarget("umum", "")).toBeNull();
    expect(LOGIN_FAILED).toBe("Nama pengguna atau kata sandi salah");
    expect(loginSessionIsNew("umum-id", "umum-id")).toBe(true);
    expect(loginSessionIsNew("umum-id", "gigi-id")).toBe(false);
    expect(loginSessionIsNew(null, "gigi-id")).toBe(false);
  });
});
