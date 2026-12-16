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


const deadHeaders = { "access-control-allow-origin": "*", "access-control-expose-headers": "*", "x-supabase-api-version": "2024-01-01" };

async function mockDead(page: import("@playwright/test").Page, gigi: ReturnType<typeof session>, opts: { dead: boolean }) {
  await page.route("https://example.supabase.co/**", async (route) => {
    const url = route.request().url();
    const cors = { "access-control-allow-origin": "*" };
    const json = (body: unknown, status = 200, headers: Record<string, string> = cors) => route.fulfill({ status, contentType: "application/json", headers, body: JSON.stringify(body) });
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: { ...cors, "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
    const dead = () => route.fulfill({ status: 403, contentType: "application/json", headers: deadHeaders, body: JSON.stringify({ code: "session_not_found", message: "Session from session_id claim in JWT does not exist" }) });
    if (url.includes("/auth/v1/user")) return opts.dead ? dead() : json(gigi.user);
    if (url.includes("/auth/v1/logout")) return opts.dead ? dead() : json({});
    if (url.includes("/auth/v1/token")) {
      const body = route.request().postDataJSON() as { password?: string };
      if (body.password !== "benar-sekali") return json({ error: "invalid_credentials", error_description: "Invalid login credentials" }, 400);
      return json(gigi);
    }
    if (url.includes("/rpc/resolve_login")) return json("seta.fransiskus+gigi@gmail.com");
    if (url.includes("/rpc/list_my_events")) return json({ is_admin: false, events: [{ id: eventId, name: "DEMO", event_date: "2026-12-17", location: "Uji", status: "aktif" }] });
    if (url.includes("/rpc/event_bootstrap")) {
      return json({ event: { name: "DEMO", event_date: "2026-12-17" }, membership: { role: "petugas", station_code: "gigi" }, roster: [], dashboard: { registered: 0, complete_all: 0, ready_to_print: 0, incomplete: 0, by_station: [], by_class: [], by_group: [], findings: [], dental_index: { lengkap: 0, parsial: 0, mean_dmft: null, mean_dmft_permanent: null } }, incomplete: [] });
    }
    return json([]);
  });
}

const sbKeys = (page: import("@playwright/test").Page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("sb-")));

test("Keluar ends a session the server already ended (logout 403 session_not_found)", async ({ page }) => {
  const gigi = session(gigiId, "gigi@example.test");
  await page.addInitScript((stored) => {
    if (!sessionStorage.getItem("seeded")) {
      localStorage.setItem("sb-example-auth-token", JSON.stringify(stored));
      sessionStorage.setItem("seeded", "1");
    }
  }, gigi);
  await mockDead(page, gigi, { dead: false });
  await page.goto(`/#/kegiatan/${eventId}/cari`);
  await expect(page.getByText("Ketuk nama untuk membuka pos gigi")).toBeVisible();
  await page.unroute("https://example.supabase.co/**");
  await mockDead(page, gigi, { dead: true });
  await page.getByRole("button", { name: "Keluar" }).click();
  await expect(page.getByLabel("Nama pengguna atau email")).toBeVisible();
  await expect(page).toHaveURL(/#\/masuk$/);
  await expect.poll(() => sbKeys(page)).toEqual([]);
  await page.reload();
  await expect(page.getByLabel("Nama pengguna atau email")).toBeVisible();
  await page.goto("/#/kegiatan");
  await expect(page.getByLabel("Nama pengguna atau email")).toBeVisible();
});

test("a stored session the server rejects is cleared on reload and on #/masuk", async ({ page }) => {
  const gigi = session(gigiId, "gigi@example.test");
  await page.addInitScript((stored) => {
    if (!sessionStorage.getItem("seeded")) {
      localStorage.setItem("sb-example-auth-token", JSON.stringify(stored));
      sessionStorage.setItem("seeded", "1");
    }
  }, gigi);
  await mockDead(page, gigi, { dead: true });
  await page.goto("/#/kegiatan");
  await expect(page.getByLabel("Nama pengguna atau email")).toBeVisible();
  await expect.poll(() => sbKeys(page)).toEqual([]);

  await page.evaluate((stored) => localStorage.setItem("sb-example-auth-token", JSON.stringify(stored)), gigi);
  await page.goto("/#/masuk");
  await page.reload();
  await expect(page.getByLabel("Nama pengguna atau email")).toBeVisible();
  await expect.poll(() => sbKeys(page)).toEqual([]);
  await expect(page.getByRole("button", { name: "Keluar" })).toHaveCount(0);
});
