import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { IdentityFollowUp } from "../../src/components/IdentityFollowUp";
import { identityNextStep, petugasOpensOwnStation, searchRoster } from "../../src/lib/identify";

function htmlFor(role: string, stationCode: string | null) {
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(IdentityFollowUp, {
        eventId: "evt",
        participantId: "pid",
        role,
        stationCode,
      }),
    ),
  );
}

describe("identity confirm for an event admin", () => {
  it("offers every station instead of doing nothing", () => {
    const step = identityNextStep("admin", null);
    expect(step.kind).toBe("open");
    if (step.kind !== "open") return;
    expect(step.stations).toEqual(["umum", "gigi", "tht", "mata"]);
    const html = htmlFor("admin", null);
    expect(html).toContain("Buka umum");
    expect(html).toContain("Buka gigi");
    expect(html).toContain("Buka tht");
    expect(html).toContain("Buka mata");
    expect(html).toContain("/kegiatan/evt/p/pid/gigi");
    expect(html).toMatch(/admin/i);
  });

  it("sends a station clerk to their own post and blocks registration", () => {
    expect(identityNextStep("petugas", "gigi")).toMatchObject({ kind: "open", stations: ["gigi"] });
    expect(identityNextStep("petugas", null).kind).toBe("blocked");
    const blocked = identityNextStep("registrasi", null);
    expect(blocked.kind).toBe("blocked");
    if (blocked.kind === "blocked") {
      expect(blocked.message).toMatch(/registrasi/);
      expect(blocked.message.length).toBeGreaterThan(20);
    }
    const html = htmlFor("registrasi", null);
    expect(html).toContain("role=\"alert\"");
    expect(html).not.toContain("Buka gigi");
  });

  it("finds a child by name or number and sends a station clerk straight to that pos", () => {
    const roster = [
      { id: "a", full_name: "Budi Santoso", participant_no: "K3-01", class_name: "3" },
      { id: "b", full_name: "Sari Budi", participant_no: "K3-02", class_name: "3" },
      { id: "c", full_name: "Ani", participant_no: "K4-01", class_name: "4" },
    ];
    expect(searchRoster(roster, "K3-01").map((row) => row.id)).toEqual(["a"]);
    expect(searchRoster(roster, "budi").map((row) => row.participant_no)).toEqual(["K3-01", "K3-02"]);
    expect(searchRoster(roster, "  ")).toEqual([]);
    expect(petugasOpensOwnStation("petugas", "mata")).toBe(true);
    expect(petugasOpensOwnStation("petugas", null)).toBe(false);
    expect(petugasOpensOwnStation("admin", null)).toBe(false);
    expect(petugasOpensOwnStation("verifikator", "gigi")).toBe(false);
  });
});
