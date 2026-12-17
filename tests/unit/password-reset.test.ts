import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { ForgotPasswordView } from "../../src/pages/ForgotPasswordPage";
import { LoginPage } from "../../src/pages/LoginPage";
import { NewPasswordUnavailable } from "../../src/pages/NewPasswordPage";
import {
  PASSWORD_MIN_LENGTH,
  RESET_COOLDOWN_MS,
  RESET_INVALID_MESSAGE,
  RESET_SENT_MESSAGE,
  parseRecoveryLocation,
  passwordProblem,
  prepareRecovery,
  recoveryBoot,
  recoveryLandingHref,
  recoveryRedirectTo,
  resetCooldownRemaining,
  setRecoveryBoot,
  startResetCooldown,
  type KeyValue,
  type RecoveryAuth,
} from "../../src/lib/passwordReset";

function memoryStore(): KeyValue & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

describe("password reset rules", () => {
  it("requires the configured minimum and a matching confirmation", () => {
    expect(PASSWORD_MIN_LENGTH).toBe(8);
    expect(passwordProblem("pendek", "pendek")).toMatch(/minimal 8/);
    expect(passwordProblem("password-baru", "lain")).toMatch(/belum sama/);
    expect(passwordProblem("password-baru", "password-baru")).toBeNull();
  });

  it("disables another send for 60 seconds without storing the email", () => {
    const store = memoryStore();
    startResetCooldown(1_000, store);
    expect(resetCooldownRemaining(1_000, store)).toBe(RESET_COOLDOWN_MS);
    expect(resetCooldownRemaining(61_000, store)).toBe(0);
    expect([...store.values.values()].join(" ")).not.toMatch(/@/);
  });

  it("points the email link at the site origin, outside the hash route", () => {
    expect(recoveryRedirectTo("https://si-rikkes-web.onrender.com")).toBe("https://si-rikkes-web.onrender.com/?recovery=1");
  });
});

describe("recovery url before the hash router", () => {
  it("reads token_hash, pkce code, and an implicit hash, and leaves ordinary routes alone", () => {
    expect(parseRecoveryLocation("https://si-rikkes-web.onrender.com/#/masuk")).toEqual({ kind: "none" });
    expect(parseRecoveryLocation("https://si-rikkes-web.onrender.com/?recovery=1&token_hash=abc&type=recovery")).toEqual({
      kind: "token_hash",
      tokenHash: "abc",
    });
    expect(parseRecoveryLocation("https://si-rikkes-web.onrender.com/?recovery=1&code=pkce-code")).toEqual({
      kind: "code",
      code: "pkce-code",
    });
    expect(parseRecoveryLocation("https://si-rikkes-web.onrender.com/#access_token=aaa&refresh_token=bbb&type=recovery")).toEqual({
      kind: "implicit",
      accessToken: "aaa",
      refreshToken: "bbb",
    });
    expect(parseRecoveryLocation("https://si-rikkes-web.onrender.com/?error_code=otp_expired&error_description=expired").kind).toBe("invalid");
    expect(parseRecoveryLocation("https://si-rikkes-web.onrender.com/#error_code=otp_expired&type=recovery").kind).toBe("invalid");
  });

  it("moves a recovery link onto #/pulihkan and drops the token", () => {
    const next = recoveryLandingHref("https://si-rikkes-web.onrender.com/?recovery=1&token_hash=abc&type=recovery");
    expect(next).toBe("https://si-rikkes-web.onrender.com/#/pulihkan");
    expect(next).not.toContain("token_hash");
  });

  it("exchanges each recovery shape once and records an invalid link", async () => {
    setRecoveryBoot({ status: "idle" });
    const calls: string[] = [];
    const auth: RecoveryAuth = {
      verifyOtp: async (args) => {
        calls.push(`otp:${args.token_hash}`);
        return { error: null };
      },
      exchangeCodeForSession: async (code) => {
        calls.push(`code:${code}`);
        return { error: null };
      },
      setSession: async (session) => {
        calls.push(`session:${session.access_token}`);
        return { error: null };
      },
    };
    let href = "https://si-rikkes-web.onrender.com/?token_hash=th&type=recovery";
    const location = {
      get href() {
        return href;
      },
      replace(next: string) {
        href = next;
      },
    };
    expect(await prepareRecovery(location, auth)).toEqual({ status: "ready" });
    expect(href).toBe("https://si-rikkes-web.onrender.com/#/pulihkan");
    expect(calls).toEqual(["otp:th"]);

    href = "https://si-rikkes-web.onrender.com/?code=one";
    expect(await prepareRecovery(location, auth)).toEqual({ status: "ready" });
    expect(calls).toEqual(["otp:th", "code:one"]);

    href = "https://si-rikkes-web.onrender.com/#access_token=aaa&refresh_token=bbb&type=recovery";
    expect(await prepareRecovery(location, auth)).toEqual({ status: "ready" });
    expect(calls).toContain("session:aaa");
    expect(href.endsWith("#/pulihkan")).toBe(true);
    expect(href).not.toContain("access_token");

    href = "https://si-rikkes-web.onrender.com/?error_code=otp_expired";
    expect(await prepareRecovery(location, auth)).toEqual({ status: "invalid" });
    expect(recoveryBoot().status).toBe("invalid");
  });
});

describe("reset screens", () => {
  it("links login to the request form and shows success after a new password", () => {
    const login = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(LoginPage)));
    expect(login).toContain("Lupa password?");
    expect(login).toContain("/lupa-password");
    const done = renderToStaticMarkup(
      createElement(MemoryRouter, { initialEntries: ["/masuk?baru=1"] }, createElement(LoginPage)),
    );
    expect(done).toContain("Password baru sudah disimpan");
  });

  it("shows one neutral sentence and a disabled resend", () => {
    const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(ForgotPasswordView, {
      email: "petugas@example.com",
      notice: RESET_SENT_MESSAGE,
      secondsLeft: 60,
      disabled: true,
      onEmail: () => {},
      onSubmit: () => {},
    })));
    expect(html).toContain(RESET_SENT_MESSAGE);
    expect(html).toContain("Tunggu 60 dtk");
    expect(html).toContain("disabled");
    expect(html).not.toContain("tidak terdaftar");
  });

  it("offers a new link when the recovery token is expired", () => {
    const html = renderToStaticMarkup(
      createElement(MemoryRouter, null, createElement(NewPasswordUnavailable, { message: RESET_INVALID_MESSAGE })),
    );
    expect(html).toContain(RESET_INVALID_MESSAGE);
    expect(html).toContain("Minta tautan baru");
    expect(html).toContain("/lupa-password");
  });
});
