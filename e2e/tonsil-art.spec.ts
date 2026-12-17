import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const userId = "11111111-1111-4111-8111-111111111111";
const eventId = "30cd5838-4d10-4f00-93ef-a2c61550e658";
const participantId = "22222222-2222-4222-8222-222222222222";
const examId = "33333333-3333-4333-8333-333333333333";

async function openTht(page: Page) {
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
        event: { name: "Pemeriksaan", event_date: "2026-12-14" },
        membership: { role: "petugas", station_code: "tht" },
        roster: [{ id: participantId, participant_no: "K3-07", full_name: "Siswa K3-07", class_name: "3", sex: "L", birth_date: "2017-03-10" }],
        dashboard: { registered: 1, complete_all: 0, ready_to_print: 0, incomplete: 1, by_station: [], by_class: [], by_group: [], findings: [], dental_index: { lengkap: 0, parsial: 0, mean_dmft: null, mean_dmft_permanent: null } },
        incomplete: [],
      });
    }
    if (url.includes("/rpc/open_station_exam")) {
      return json({
        ok: true,
        student: { full_name: "Siswa K3-07", participant_no: "K3-07", class_name: "3", sex: "L", birth_date: "2017-03-10", event_date: "2026-12-14" },
        exam: {
          id: examId, version: 1, status: "belum_diperiksa", outcome: "belum_dinilai", recommendation: null, anjuran_text: null,
          normal_explicit: false, verified_at: null, not_done_reason: null, general: null, teeth: [], dental_findings: [], meta: null,
          ent: { hearing_performed: false, hearing_method: null, hearing_right: null, hearing_left: null, hearing_impression: null, notes: null, section_choices: {} },
          ent_findings: [], eye: null, eye_findings: [],
        },
      });
    }
    return json([]);
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(`/#/kegiatan/${eventId}/p/${participantId}/tht`);
  await page.getByRole("button", { name: "Identitas sesuai" }).click();
  await expect(page.getByRole("img", { name: "Gambar orofaring" })).toBeVisible();
}

test("tonsil diagram shows Brodsky grades and has no faringitis chip", async ({ page }) => {
  mkdirSync("/opt/cursor/artifacts", { recursive: true });
  await openTht(page);
  await expect(page.getByRole("button", { name: "Faringitis" })).toHaveCount(0);
  const mouth = page.locator(".mouth");
  await mouth.scrollIntoViewIfNeeded();
  await mouth.screenshot({ path: "/opt/cursor/artifacts/tonsil-t1-t1.png" });

  await page.getByRole("button", { name: "Tonsil kanan" }).click();
  await page.getByRole("group", { name: "Ukuran tonsil kanan" }).getByRole("button", { name: /T3:/ }).click();
  await mouth.screenshot({ path: "/opt/cursor/artifacts/tonsil-t3-kanan.png" });

  await page.getByRole("group", { name: "Ukuran tonsil kanan" }).getByRole("button", { name: /T4:/ }).click();
  await page.getByRole("button", { name: "Tonsil kiri" }).click();
  await page.getByRole("group", { name: "Ukuran tonsil kiri" }).getByRole("button", { name: /T4:/ }).click();
  await mouth.screenshot({ path: "/opt/cursor/artifacts/tonsil-t4-t4.png" });
});
