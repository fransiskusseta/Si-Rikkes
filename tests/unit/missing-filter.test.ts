import { describe, expect, it } from "vitest";
import { filterMissingStudents, totalExamStations } from "../../src/pages/DashboardPage";

const rows = [
  { participant_no: "1", full_name: "Ani", class_name: "1A", missing_stations: ["gigi"] },
  { participant_no: "2", full_name: "Budi", class_name: "1A", missing_stations: ["umum", "gigi", "tht", "mata"] },
  { participant_no: "3", full_name: "Cici", class_name: "2B", missing_stations: ["tht", "mata"] },
  { participant_no: "4", full_name: "Dedi", class_name: "2B", missing_stations: ["umum", "gigi", "tht", "mata", "lain"] },
];

describe("masih kurang filters", () => {
  it("uses at least four stations and splits partial from not started", () => {
    expect(totalExamStations(0)).toBe(4);
    expect(totalExamStations(4)).toBe(4);
    expect(totalExamStations(5)).toBe(5);
    const filtered = filterMissingStudents(rows, { className: "", station: "", scope: "partial", totalStations: 4 });
    expect(filtered.partial).toBe(2);
    expect(filtered.none).toBe(2);
    expect(filtered.all).toBe(4);
    expect(filtered.shown.map((row) => row.participant_no)).toEqual(["1", "3"]);
    expect(filterMissingStudents(rows, { className: "", station: "", scope: "none", totalStations: 4 }).shown.map((row) => row.participant_no)).toEqual(["2", "4"]);
  });

  it("counts inside the selected class and station", () => {
    const filtered = filterMissingStudents(rows, { className: "1A", station: "gigi", scope: "all", totalStations: 4 });
    expect(filtered.all).toBe(2);
    expect(filtered.partial).toBe(1);
    expect(filtered.none).toBe(1);
    expect(filtered.shown.map((row) => row.full_name)).toEqual(["Ani", "Budi"]);
  });
});
