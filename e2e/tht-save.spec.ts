import { expect, test } from "@playwright/test";

const userId = "11111111-1111-4111-8111-111111111111";
const eventId = "30cd5838-4d10-4f00-93ef-a2c61550e658";
const participantId = "22222222-2222-4222-8222-222222222222";
const examId = "33333333-3333-4333-8333-333333333333";

test("THT Simpan sends findings and Ada kelainan in one request", async ({ page }) => {
  const session = {
    access_token: "eyJhbGciOiJub25lIn0.eyJyb2xlIjoiYXV0aGVudGljYXRlZCIsInN1YiI6IjExMTExMTExLTExMTEtNDExMS04MTExLTExMTExMTExMTExMSJ9.sig",
    refresh_token: "refresh-token",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    token_type: "bearer",
    user: { id: userId, aud: "authenticated", role: "authenticated", email: "tht@example.com" },
  };
  const captured: { body: { p_outcome?: string; p_recommendation?: string; p_payload?: { findings?: { code: string; side: string }[]; sections?: Record<string, string>; hearing_impression?: string } } | null } = { body: null };

  await page.addInitScript((stored) => {
    localStorage.setItem("sb-example-auth-token", JSON.stringify(stored));
  }, session);

  await page.route("https://example.supabase.co/**", async (route) => {
    const url = route.request().url();
    const accept = route.request().headers().accept ?? "";
    const one = accept.includes("vnd.pgrst.object");
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (url.includes("/auth/v1/user")) return json(session.user);
    if (url.includes("/auth/v1/token")) return json(session);
    if (url.includes("/rpc/event_bootstrap")) {
      return json({
        event: { name: "Kegiatan uji", event_date: "2026-12-14" },
        membership: { role: "petugas", station_code: "tht" },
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
    if (url.includes("/rpc/save_station_visit")) {
      captured.body = route.request().postDataJSON();
      return json({ ok: true, version: 2, exam: { ...blankExam, version: 2, status: "selesai", outcome: "kelainan" } });
    }
    if (url.includes("/rest/v1/events")) return json(one ? { name: "Kegiatan uji" } : [{ name: "Kegiatan uji" }]);
    if (url.includes("/rest/v1/event_memberships")) {
      return json(one ? { role: "petugas", event_stations: { code: "tht" } } : [{ role: "petugas", event_stations: { code: "tht" } }]);
    }
    if (url.includes("/rest/v1/participants")) {
      const student = { id: participantId, full_name: "Siswa K3-07", participant_no: "K3-07", qr_token: "ab".repeat(16), sex: "L", birth_date: "2017-03-10", event_classes: { name: "3" }, events: { event_date: "2026-12-14" } };
      return json(one ? student : [student]);
    }
    if (url.includes("/rest/v1/examinations")) {
      return json([{
        id: examId,
        version: 1,
        status: "belum_diperiksa",
        outcome: "belum_dinilai",
        recommendation: null,
        anjuran_text: null,
        normal_explicit: false,
        verified_at: null,
        not_done_reason: null,
        event_stations: { code: "tht" },
        general_results: null,
        dental_tooth_status: [],
        dental_findings: [],
        dental_exam_meta: null,
        ent_results: null,
        ent_findings: [],
        eye_results: null,
        eye_findings: [],
      }]);
    }
    return json(one ? null : []);
  });

  await page.goto(`/#/kegiatan/${eventId}/p/${participantId}/tht`);
  await expect(page.getByRole("button", { name: "Identitas sesuai" })).toBeEnabled();
  await page.getByRole("button", { name: "Identitas sesuai" }).click();
  const rightEar = page.locator("section").filter({ has: page.getByRole("heading", { name: "Telinga kanan" }) });
  const leftEar = page.locator("section").filter({ has: page.getByRole("heading", { name: "Telinga kiri" }) });
  await rightEar.getByRole("button", { name: "Normal" }).click();
  await leftEar.getByRole("button", { name: "Ada kelainan" }).click();
  await leftEar.getByRole("button", { name: "Serumen obturan" }).click();
  await page.getByRole("button", { name: "Dilakukan", exact: true }).click();
  await page.getByRole("button", { name: "tes bisik" }).click();
  const hearRight = page.locator("section").filter({ has: page.getByRole("heading", { name: "Hasil kanan" }) });
  const hearLeft = page.locator("section").filter({ has: page.getByRole("heading", { name: "Hasil kiri" }) });
  await hearRight.getByRole("button", { name: "Normal" }).click();
  await hearLeft.getByRole("button", { name: "Normal" }).click();
  await page.getByRole("heading", { name: "Hidung", exact: true }).locator("xpath=following-sibling::div[1]").getByRole("button", { name: "Normal" }).click();
  await page.getByRole("button", { name: "Tonsil kanan" }).click();
  await page.getByRole("group", { name: "Ukuran tonsil kanan" }).getByRole("button", { name: /T1:/ }).click();
  await page.getByRole("button", { name: "Tonsil kiri" }).click();
  await page.getByRole("group", { name: "Ukuran tonsil kiri" }).getByRole("button", { name: /T3:/ }).click();
  await page.getByRole("button", { name: "Simpan" }).click();

  await expect.poll(() => captured.body?.p_outcome).toBe("kelainan");
  expect(captured.body?.p_payload?.hearing_impression).toBe("normal");
  expect(captured.body?.p_payload?.sections?.telinga_kanan).toBe("normal");
  expect(captured.body?.p_payload?.sections?.hidung).toBe("normal");
  expect(captured.body?.p_payload?.findings).toEqual(expect.arrayContaining([
    expect.objectContaining({ code: "serumen_sumbatan", side: "kiri" }),
    expect.objectContaining({ code: "tonsil_t1", side: "kanan" }),
    expect.objectContaining({ code: "tonsil_t3", side: "kiri" }),
  ]));
  expect(captured.body?.p_recommendation).toBe("Rujuk sesuai temuan pemeriksaan THT");
});
