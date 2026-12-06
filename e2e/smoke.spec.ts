import { expect, test } from "@playwright/test";

test("login shell is usable on a phone-sized screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "SI-RIKKES" })).toBeVisible();
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByLabel("Kata sandi")).toBeVisible();
  await expect(page.getByRole("button", { name: "Masuk" })).toBeVisible();
  await expect(page.getByText("Tidak ada pendaftaran mandiri")).toBeVisible();
});

test("empty login does not claim success", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page.getByText("Tersimpan")).toHaveCount(0);
  await expect(page).toHaveURL(/\/(#\/)?$/);
});
