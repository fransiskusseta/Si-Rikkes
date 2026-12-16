import { expect, test } from "@playwright/test";

test("a username is resolved to an email, and an unknown name looks like a wrong password", async ({ page }) => {
  const tokenEmails: string[] = [];
  await page.route("https://example.supabase.co/**", async (route) => {
    const url = route.request().url();
    if (url.includes("/rpc/resolve_login")) {
      const body = route.request().postDataJSON() as { p_username?: string };
      const email = body.p_username === "umum" ? "seta.fransiskus+umum@gmail.com" : null;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(email) });
    }
    if (url.includes("/auth/v1/token")) {
      const body = route.request().postDataJSON() as { email?: string };
      tokenEmails.push(body.email ?? "");
      return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "invalid_grant" }) });
    }
    return route.continue();
  });

  await page.goto("/");
  await page.getByLabel("Nama pengguna atau email").fill("TidakAda");
  await page.getByLabel("Kata sandi").fill("rahasia-panjang");
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page.getByRole("alert")).toHaveText("Nama pengguna atau kata sandi salah");
  expect(tokenEmails).toEqual([]);

  await page.getByLabel("Nama pengguna atau email").fill("Umum");
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page.getByRole("alert")).toHaveText("Nama pengguna atau kata sandi salah");
  expect(tokenEmails).toEqual(["seta.fransiskus+umum@gmail.com"]);

  await page.getByLabel("Nama pengguna atau email").fill("seta.fransiskus+gigi@gmail.com");
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page.getByRole("alert")).toHaveText("Nama pengguna atau kata sandi salah");
  expect(tokenEmails).toEqual(["seta.fransiskus+umum@gmail.com", "seta.fransiskus+gigi@gmail.com"]);
});
