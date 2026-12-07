import { expect, test } from "@playwright/test";

const userId = "11111111-1111-4111-8111-111111111111";
const eventId = "30cd5838-4d10-4f00-93ef-a2c61550e658";
const participantId = "22222222-2222-4222-8222-222222222222";
const examId = "33333333-3333-4333-8333-333333333333";

test("odontogram keeps the wisdom switch and serializes rapid ticks", async ({ page }) => {
  const session = {
    access_token: "eyJhbGciOiJub25lIn0.eyJyb2xlIjoiYXV0aGVudGljYXRlZCIsInN1YiI6IjExMTExMTExLTExMTEtNDExMS04MTExLTExMTExMTExMTExMSJ9.sig",
    refresh_token: "refresh-token",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    token_type: "bearer",
    user: { id: userId, aud: "authenticated", role: "authenticated", email: "gigi@example.com" },
  };
  const saves: { version: number; code: string }[] = [];

  await page.addInitScript((stored) => {
    localStorage.setItem("sb-example-auth-token", JSON.stringify(stored));
  }, session);

  await page.route("https://example.supabase.co/**", async (route) => {
    const url = route.request().url();
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (url.includes("/auth/v1/user")) return json(session.user);
    if (url.includes("/auth/v1/token")) return json(session);
    if (url.includes("/rpc/event_bootstrap")) {
      return json({
        event: { name: "Kegiatan uji", event_date: "2026-12-14" },
        membership: { role: "petugas", station_code: "gigi" },
        roster: [{ id: participantId, participant_no: "K3-07", full_name: "Siswa K3-07", class_name: "3", sex: "L", birth_date: "2017-03-10" }],
        dashboard: { registered: 1, complete_all: 0, ready_to_print: 0, incomplete: 1, by_station: [], by_class: [], by_group: [], findings: [], dental_index: { lengkap: 0, parsial: 0, mean_dmft: null, mean_dmft_permanent: null } },
        incomplete: [],
      });
    }
    const blankExam = {
      id: examId, version: 1, status: "belum_diperiksa", outcome: "belum_dinilai", recommendation: null, anjuran_text: null,
      normal_explicit: false, verified_at: null, not_done_reason: null, general: null, teeth: [], dental_findings: [], meta: null,
      ent: null, ent_findings: [], eye: null, eye_findings: [],
    };
    if (url.includes("/rpc/open_station_exam")) {
      return json({
        ok: true,
        student: { full_name: "Siswa K3-07", participant_no: "K3-07", class_name: "3", sex: "L", birth_date: "2017-03-10", event_date: "2026-12-14" },
        exam: blankExam,
      });
    }
    if (url.includes("/rpc/save_dental_finding")) {
      const body = route.request().postDataJSON() as { p_expected_version: number; p_finding: { code: string } };
      saves.push({ version: body.p_expected_version, code: body.p_finding.code });
      await new Promise((resolve) => setTimeout(resolve, 200));
      return json({ ok: true, version: body.p_expected_version + 1 });
    }
    return json([]);
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/#/kegiatan/${eventId}/p/${participantId}/gigi`);
  await page.getByRole("button", { name: "Identitas sesuai" }).click();
  const upperMolar = page.locator('svg[data-shape="molar"][data-crown="down"][data-roots="3"]').first();
  const lowerMolar = page.locator('svg[data-shape="molar"][data-crown="up"][data-roots="2"]').first();
  await expect(upperMolar).toBeVisible();
  await expect(lowerMolar).toBeVisible();
  await expect(page.locator('svg[data-shape="incisor"]').first()).toBeVisible();
  await page.setViewportSize({ width: 360, height: 800 });
  const narrow = await page.locator(".tooth-row").first().boundingBox();
  expect(narrow && narrow.x).toBeGreaterThanOrEqual(0);
  expect(narrow && narrow.x + narrow.width).toBeLessThanOrEqual(360);
  await page.setViewportSize({ width: 390, height: 844 });
  const drawn = await upperMolar.boundingBox();
  const tile = await page.getByRole("button", { name: "16", exact: true }).boundingBox();
  expect(drawn && drawn.height).toBeGreaterThanOrEqual(46);
  expect(drawn && drawn.height).toBeLessThanOrEqual(58);
  expect(tile && tile.height / tile.width).toBeGreaterThan(1.45);
  const row = await page.locator(".tooth-row").first().boundingBox();
  expect(row && row.x).toBeGreaterThanOrEqual(0);
  expect(row && row.x + row.width).toBeLessThanOrEqual(390);
  await page.locator(".tooth-grid").screenshot({ path: "/opt/cursor/artifacts/odontogram-gigi-tetap-390.png" });
  await page.setViewportSize({ width: 1280, height: 900 });
  const widePermanent = await page.getByRole("button", { name: "16", exact: true }).boundingBox();
  expect(widePermanent && widePermanent.width).toBeLessThan(80);
  await page.getByRole("button", { name: "Gigi susu" }).click();
  const primaryTile = await page.getByRole("button", { name: "55", exact: true }).boundingBox();
  expect(primaryTile && primaryTile.width).toBeLessThan(80);
  expect(primaryTile && primaryTile.height).toBeLessThan(140);
  await page.getByRole("button", { name: "Gigi tetap" }).click();
  await page.setViewportSize({ width: 390, height: 844 });

  const show = page.getByRole("switch", { name: "Tampilkan gigi bungsu (8)" });
  await expect(show).toBeVisible();
  await show.click();
  const hide = page.getByRole("switch", { name: "Sembunyikan gigi bungsu" });
  await expect(hide).toBeVisible();
  await expect(page.getByRole("button", { name: "18", exact: true })).toBeVisible();
  await hide.click();
  await expect(page.getByRole("switch", { name: "Tampilkan gigi bungsu (8)" })).toBeVisible();
  await expect(page.getByRole("button", { name: "18", exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "16", exact: true }).click();
  const karies = page.getByRole("checkbox", { name: "Karies", exact: true });
  const plak = page.getByRole("checkbox", { name: "Plak", exact: true });
  const abses = page.getByRole("checkbox", { name: "Abses", exact: true });
  await karies.click();
  await plak.click();
  await abses.click();
  await expect(karies).toBeChecked();
  await expect(plak).toBeChecked();
  await expect(abses).toBeChecked();
  await expect.poll(() => saves.map((save) => `${save.version}:${save.code}`)).toEqual(["1:karies", "2:plak", "3:abses"]);
});
