import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { spaFallbackPaths, writeSpaFallbacks } from "../../scripts/spa-fallback";

describe("SPA file fallback", () => {
  it("copies index.html to each top-level route", () => {
    const dir = mkdtempSync(join(tmpdir(), "si-rikkes-spa-"));
    writeFileSync(join(dir, "index.html"), "<!doctype html><title>SI-RIKKES</title>");
    writeSpaFallbacks(dir);
    expect(spaFallbackPaths).toEqual(["masuk", "kegiatan"]);
    expect(readFileSync(join(dir, "404.html"), "utf8")).toContain("SI-RIKKES");
    for (const route of spaFallbackPaths) {
      expect(readFileSync(join(dir, route, "index.html"), "utf8")).toContain("SI-RIKKES");
      expect(readFileSync(join(dir, `${route}.html`), "utf8")).toContain("SI-RIKKES");
    }
  });
});