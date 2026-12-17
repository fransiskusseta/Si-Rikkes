import { expect, test } from "@playwright/test";

const eventId = "ae6553ce-3edc-4429-8728-49b9d302789f";
const gigiId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const umumId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";

function token(sub: string): string {
  const payload = Buffer.from(JSON.stringify({
    sub,
    role: "authenticated",
    exp: Math.floor(Date.now() / 1000) + 3600,
  })).toString("base64url");
  return `eyJhbGciOiJub25lIn0.${payload}.sig`;
}

function session(sub: string, email: string) {
  return {
    access_token: token(sub),
    refresh_token: `refresh-${sub}`,
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    token_type: "bearer",
    user: { id: sub, aud: "authenticated", role: "authenticated", email },
  };
}

test("logout then a failed login does not keep the previous pos, and a later login shows the new pos", async ({ page }) => {
  const gigi = session(gigiId, "seta.fransiskus+gigi@gmail.com");
  const umum = session(umumId, "seta.fransiskus+umum@gmail.com");
  // Seed once per tab: Keluar now reloads #/masuk, and a re-seed on reload would fake a session.
  await page.addInitScript((stored) => {
    if (sessionStorage.getItem("seeded")) return;
    localStorage.setItem("sb-example-auth-token", JSON.stringify(stored));
    sessionStorage.setItem("seeded", "1");
  }, gigi);

  await page.route("https://example.supabase.co/**", async (route) => {
    const url = route.request().url();
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    const bearer = (route.request().headers().authorization ?? "").replace(/^Bearer\s+/i, "");
    const sub = bearer === gigi.access_token ? "gigi" : bearer === umum.access_token ? "umum" : null;
    if (url.includes("/auth/v1/user")) {
      if (sub === "gigi") return json(gigi.user);
      if (sub === "umum") return json(umum.user);
      return json({ message: "no session" }, 401);
    }
    if (url.includes("/auth/v1/logout")) return json({});
    if (url.includes("/auth/v1/token")) {
      const body = route.request().postDataJSON() as { email?: string; password?: string; refresh_token?: string };
      if (body.refresh_token === umum.refresh_token) return json(umum);
      if (body.refresh_token === gigi.refresh_token) return json(gigi);
      if (body.password !== "benar-sekali") return json({ error: "invalid_credentials", error_description: "Invalid login credentials" }, 400);
      if (body.email === "seta.fransiskus+umum@gmail.com") return json(umum);
      return json({ error: "invalid_credentials" }, 400);
    }
    if (url.includes("/rpc/resolve_login")) {
      const body = route.request().postDataJSON() as { p_username?: string };
      const email = body.p_username === "umum" ? "seta.fransiskus+umum@gmail.com" : body.p_username === "gigi" ? "seta.fransiskus+gigi@gmail.com" : null;
      return json(email);
    }
    if (url.includes("/rpc/list_my_events")) {
      return json({ is_admin: false, events: [{ id: eventId, name: "DEMO", event_date: "2026-12-17", location: "Uji", status: "aktif" }] });
    }
    if (url.includes("/rpc/event_bootstrap")) {
      const station = sub === "umum" ? "umum" : "gigi";
      return json({
        event: { name: "DEMO", event_date: "2026-12-17" },
        membership: { role: "petugas", station_code: station },
        roster: [],
        dashboard: { registered: 0, complete_all: 0, ready_to_print: 0, incomplete: 0, by_station: [], by_class: [], by_group: [], findings: [], dental_index: { lengkap: 0, parsial: 0, mean_dmft: null, mean_dmft_permanent: null } },
        incomplete: [],
      });
    }
    return json([]);
  });

  await page.goto(`/#/kegiatan/${eventId}/cari`);
  await expect(page.getByText("Ketuk nama untuk membuka pos gigi")).toBeVisible();

  await page.getByRole("button", { name: "Keluar" }).click();
  await expect(page.getByLabel("Nama pengguna atau email")).toBeVisible();
  await expect(page.getByText("Ketuk nama untuk membuka pos gigi")).toHaveCount(0);
  await expect.poll(async () => page.evaluate(() => localStorage.getItem("sb-example-auth-token"))).toBeNull();

  await page.getByLabel("Nama pengguna atau email").fill("umum");
  await page.getByLabel("Kata sandi").fill("salah-sekali");
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page.getByRole("alert")).toHaveText("Nama pengguna atau kata sandi salah");
  await expect(page).toHaveURL(/#\/(masuk)?$/);
  await expect(page.getByText("Ketuk nama untuk membuka pos gigi")).toHaveCount(0);
  await expect.poll(async () => page.evaluate(() => localStorage.getItem("sb-example-auth-token"))).toBeNull();

  await page.getByLabel("Kata sandi").fill("benar-sekali");
  await page.getByRole("button", { name: "Masuk" }).click();
  await page.getByRole("link", { name: "DEMO" }).click();
  await page.getByRole("link", { name: "Cari siswa" }).click();
  await expect(page.getByText("Ketuk nama untuk membuka pos umum")).toBeVisible();
  await expect(page.getByText("Ketuk nama untuk membuka pos gigi")).toHaveCount(0);
});
