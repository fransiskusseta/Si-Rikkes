import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { USERS } from "../../src/lib/synthetic/cohort";

const sql = readFileSync("supabase/seed/synthetic_hosted.sql", "utf8");

describe("hosted synthetic seed", () => {
  it("does not write auth users, profiles, or memberships", () => {
    expect(sql).not.toMatch(/insert into auth\.users/i);
    expect(sql).not.toMatch(/insert into public\.staff_profiles/i);
    expect(sql).not.toMatch(/insert into public\.event_memberships/i);
    expect(sql).not.toMatch(/insert into public\.report_print_jobs/i);
    for (const user of Object.values(USERS)) {
      expect(sql.includes(user.id)).toBe(false);
    }
  });

  it("leaves examiner and verification columns null and can refill the existing event", () => {
    const examInserts = sql.split("\n").filter((line) => line.startsWith("insert into public.examinations"));
    expect(examInserts.length).toBe(601);
    for (const line of examInserts) {
      expect(line).toContain(", null, null, null, 1 from public.event_stations");
      expect(line).toContain("on conflict (participant_id, station_id) do nothing");
    }
    const events = sql.split("\n").filter((line) => line.startsWith("insert into public.events"));
    expect(events).toHaveLength(2);
    for (const line of events) {
      expect(line).toContain(", null) on conflict (id) do nothing;");
    }
    expect(sql).toContain("30cd5838-4d10-4f00-93ef-a2c61550e658");
  });
});