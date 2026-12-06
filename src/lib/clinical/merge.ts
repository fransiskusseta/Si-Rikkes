import { countsAsNormal } from "./validation";

export type StationCode = "umum" | "gigi" | "tht" | "mata";

export interface StationSnapshot {
  code: StationCode;
  required: boolean;
  status: "belum_diperiksa" | "dalam_proses" | "selesai" | "tidak_dilakukan" | "tidak_ada_baris";
  outcome: "belum_dinilai" | "normal" | "kelainan" | "tidak_diperiksa" | null;
  normalExplicit: boolean;
  verified: boolean;
  recommendation: string | null;
  notDoneReason: string | null;
}

export interface MergedScreening {
  complete: boolean;
  approvedForPrint: boolean;
  missing: StationCode[];
  normalCount: number;
  kelainanCount: number;
  unexaminedCount: number;
  inProgressCount: number;
  notDoneCount: number;
  /** Stations that are unexamined or in progress but were marked normal. Must stay 0. */
  unexaminedMarkedNormal: StationCode[];
}

const DONE = new Set(["selesai", "tidak_dilakukan"]);

export function mergeStations(stations: StationSnapshot[]): MergedScreening {
  const required = stations.filter((station) => station.required);
  const missing = required.filter((station) => !DONE.has(station.status)).map((station) => station.code);
  const approvedForPrint =
    missing.length === 0 && required.every((station) => station.verified);
  return {
    complete: missing.length === 0,
    approvedForPrint,
    missing,
    normalCount: stations.filter((station) => countsAsNormal(station)).length,
    kelainanCount: stations.filter((station) => station.status === "selesai" && station.outcome === "kelainan")
      .length,
    unexaminedCount: stations.filter(
      (station) => station.status === "belum_diperiksa" || station.status === "tidak_ada_baris",
    ).length,
    inProgressCount: stations.filter((station) => station.status === "dalam_proses").length,
    notDoneCount: stations.filter((station) => station.status === "tidak_dilakukan").length,
    unexaminedMarkedNormal: stations
      .filter(
        (station) =>
          (station.status === "belum_diperiksa" ||
            station.status === "tidak_ada_baris" ||
            station.status === "dalam_proses") &&
          station.outcome === "normal",
      )
      .map((station) => station.code),
  };
}

/** Saving one station must not change another station's clinical payload. */
export function applyStationPatch<T extends { code: StationCode; payload: unknown }>(
  stations: T[],
  code: StationCode,
  payload: unknown,
): T[] {
  return stations.map((station) => (station.code === code ? { ...station, payload } : station));
}
