import { expect, test, type Page } from "@playwright/test";

const userId = "11111111-1111-4111-8111-111111111111";
const eventId = "30cd5838-4d10-4f00-93ef-a2c61550e658";
const participantId = "22222222-2222-4222-8222-222222222222";
const examId = "33333333-3333-4333-8333-333333333333";
const eventName = "Pemeriksaan kesehatan SDN 02 Tanjungpinang Kota";

async function openStation(page: Page, station: string) {
  const session = {
    access_token: "eyJhbGciOiJub25lIn0.eyJyb2xlIjoiYXV0aGVudGljYXRlZCIsInN1YiI6IjExMTExMTExLTExMTEtNDExMS04MTExLTExMTExMTExMTExMSJ9.sig",
    refresh_token: "refresh-token",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    token_type: "bearer",
    user: { id: userId, aud: "authenticated", role: "authenticated", email: "admin@example.com" },
  };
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
        event: { name: eventName, event_date: "2026-12-14" },
        membership: { role: "admin", station_code: null },
        roster: [{ id: participantId, participant_no: "K3-07", full_name: "Siswa K3-07", class_name: "3", sex: "L", birth_date: "2017-03-10" }],
        dashboard: { registered: 1, complete_all: 0, ready_to_print: 0, incomplete: 1, by_station: [], by_class: [], by_group: [], findings: [], dental_index: { lengkap: 0, parsial: 0, mean_dmft: null, mean_dmft_permanent: null } },
        incomplete: [],
      });
    }
    const blankExam = {
      id: examId, version: 1, status: "belum_diperiksa", outcome: "belum_dinilai", recommendation: null, anjuran_text: null,
      normal_explicit: false, verified_at: null, not_done_reason: null, general: null, teeth: [], dental_findings: [], meta: null,
      ent: { hearing_performed: true, hearing_method: "tes bisik", hearing_right: "unset", hearing_left: "unset", hearing_impression: "normal", notes: null, section_choices: {} },
      ent_findings: [],
      eye: { method: "Snellen", distance_m: 6, correction: "tanpa_koreksi", visus_od: "3/60", visus_os: "6/6", notes: null, section_choices: { mata: "abnormal" } },
      eye_findings: [{ id: "eye-1", code: "dugaan_refraksi", side: "bilateral", detail: null }],
    };
    if (url.includes("/rpc/open_station_exam")) {
      return json({
        ok: true,
        student: { full_name: "Siswa K3-07", participant_no: "K3-07", class_name: "3", sex: "L", birth_date: "2017-03-10", event_date: "2026-12-14" },
        exam: blankExam,
      });
    }
    if (url.includes("/rpc/list_anjuran_templates")) {
      return json([
        { station_code: "mata", outcome: "kelainan", body: "Konsultasi ke poli mata RSAL dr. Midiyato Suratani" },
      ]);
    }
    return json([]);
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(`/#/kegiatan/${eventId}/p/${participantId}/${station}`);
  await page.getByRole("button", { name: "Identitas sesuai" }).click();
  await expect(page.getByRole("button", { name: "Simpan" })).toBeVisible();
}

async function overflowReport(page: Page): Promise<string> {
  return page.evaluate(() => {
    const limit = window.innerWidth + 1;
    const rows = [...document.querySelectorAll("body *")]
      .filter((el) => el.getBoundingClientRect().right > limit)
      .slice(0, 6)
      .map((el) => `${el.tagName}.${String(el.className).slice(0, 40)} right=${Math.round(el.getBoundingClientRect().right)}`);
    return `scroll=${document.documentElement.scrollWidth} inner=${window.innerWidth} ${rows.join(" | ")}`;
  });
}

test("phone width does not scroll sideways on THT, gigi, mata, or umum", async ({ page }) => {
  await openStation(page, "tht");
  await expect(page.getByRole("button", { name: "Curiga gangguan" }).first()).toBeVisible();
  const fits = async () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(await fits(), await overflowReport(page)).toBe(true);

  const tiles = page.locator(".picker-tile");
  const count = await tiles.count();
  expect(count).toBeGreaterThan(0);
  for (let index = 0; index < count; index += 1) {
    const box = await tiles.nth(index).boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  const tonsil = await page.getByRole("button", { name: "Tonsil kanan" }).boundingBox();
  expect(tonsil?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(tonsil?.height ?? 0).toBeGreaterThanOrEqual(44);

  const hearing = await page.getByRole("button", { name: "Curiga gangguan" }).last().boundingBox();
  const viewport = page.viewportSize();
  expect((hearing?.x ?? 0) + (hearing?.width ?? 0)).toBeLessThanOrEqual((viewport?.width ?? 360) + 1);

  await page.locator(".app-header").screenshot({ path: "/opt/cursor/artifacts/tht-360-header.png" });
  await page.locator(".app-nav").screenshot({ path: "/opt/cursor/artifacts/tht-360-nav.png" });
  await page.locator(".membrane-col").first().screenshot({ path: "/opt/cursor/artifacts/tht-360-membrane.png" });
  await page.locator(".oropharynx").screenshot({ path: "/opt/cursor/artifacts/tht-360-tonsils.png" });
  await page.getByRole("heading", { name: "Hasil kiri" }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: "/opt/cursor/artifacts/tht-360-hearing.png" });

  for (const station of ["gigi", "mata", "umum"]) {
    await page.goto(`/#/kegiatan/${eventId}/p/${participantId}/${station}`);
    const confirm = page.getByRole("button", { name: "Identitas sesuai" });
    if (await confirm.isVisible().catch(() => false)) await confirm.click();
    await expect(page.getByText(`Pos ${station}.`)).toBeVisible();
    await expect(page.getByRole("button", { name: "Simpan" })).toBeVisible();
    expect(await fits(), `${station} ${await overflowReport(page)}`).toBe(true);
    if (station === "mata") {
      await expect(page.getByRole("heading", { name: "Kesimpulan" })).toBeVisible();
      await expect(page.getByText("Penurunan visus kanan")).toBeVisible();
      await expect(page.getByText("Dugaan kelainan refraksi, mata kanan")).toBeVisible();
      await expect(page.getByText("dugaan_refraksi")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Ada kelainan" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Dugaan refraksi" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Penurunan visus kanan" })).toHaveCount(0);
      const visus = page.getByRole("button", { name: "6/6", exact: true });
      expect(await visus.count()).toBeGreaterThanOrEqual(1);
      await expect(page.getByText("Wajib").first()).toBeVisible();
      await expect(page.getByRole("button", { name: "3/60", exact: true })).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByText("Konsultasi ke poli mata RSAL dr. Midiyato Suratani")).toBeVisible();
      await expect(page.getByText("Koreksi: Tanpa koreksi")).toBeVisible();
      await expect(page.getByText("tanpa_koreksi")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Tanpa koreksi" })).toHaveAttribute("aria-pressed", "true");
      const strabismus = page.getByRole("group", { name: "Strabismus" });
      await strabismus.screenshot({ path: "/opt/cursor/artifacts/mata-360-strabismus.png" });
      for (const button of [
        visus.first(),
        page.getByRole("button", { name: "<6/60" }).first(),
        page.getByRole("button", { name: "Hitung jari" }).first(),
        page.getByRole("button", { name: "1/300 (goyangan tangan)" }).first(),
        page.getByRole("button", { name: "Snellen" }),
        page.getByRole("button", { name: "Tanpa koreksi" }),
        page.getByRole("button", { name: "Kacamata", exact: true }),
        page.getByRole("button", { name: "Lensa kontak" }),
        page.getByRole("button", { name: "Punya kacamata, tidak dibawa" }),
        strabismus.getByRole("button", { name: "Tidak ada" }),
        strabismus.getByRole("button", { name: "Ada", exact: true }),
      ]) {
        const box = await button.boundingBox();
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
        expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(361);
      }
    }
  }
  await page.goto(`/#/kegiatan/${eventId}/anjuran`);
  await expect(page.getByRole("heading", { name: "Template anjuran" })).toBeVisible();
  await expect(page.locator("textarea").nth(7)).toHaveValue("Konsultasi ke poli mata RSAL dr. Midiyato Suratani");
  expect(await fits(), await overflowReport(page)).toBe(true);
  const saveTemplate = page.getByRole("button", { name: "Simpan" }).first();
  const saveBox = await saveTemplate.boundingBox();
  expect(saveBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  await page.screenshot({ path: "/opt/cursor/artifacts/anjuran-templates-360.png" });
});
