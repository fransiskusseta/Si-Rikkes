import { describe, expect, it } from "vitest";
import { hashRedirectTarget } from "../../src/lib/hashRedirect";

describe("path to hash redirect", () => {
  it("leaves the site root alone so auth callbacks stay on /", () => {
    expect(hashRedirectTarget("/", "")).toBeNull();
    expect(hashRedirectTarget("/", "?code=abc")).toBeNull();
    expect(hashRedirectTarget("/index.html", "")).toBeNull();
  });

  it("keeps a PKCE code in the query string, not inside the hash", () => {
    expect(hashRedirectTarget("/kegiatan/evt/cari", "?code=abc")).toBe("/?code=abc#/kegiatan/evt/cari");
  });

  it("turns a nested reload path into a hash URL", () => {
    expect(hashRedirectTarget("/kegiatan/evt/cari", "")).toBe("/#/kegiatan/evt/cari");
    expect(hashRedirectTarget("/kegiatan/", "")).toBe("/#/kegiatan");
    expect(hashRedirectTarget("/masuk.html", "")).toBe("/#/masuk");
  });
});
