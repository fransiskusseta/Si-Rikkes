import { useEffect, useState } from "react";
import { rpc } from "./api";
import { anjuranFor, type AnjuranOutcome, type AnjuranStation, type AnjuranTemplate } from "./clinical/anjuran";

let cached: Promise<AnjuranTemplate[] | null> | null = null;
let latest: AnjuranTemplate[] | null = null;

export function loadAnjuranTemplates(): Promise<AnjuranTemplate[] | null> {
  if (!cached) {
    cached = rpc<AnjuranTemplate[]>("list_anjuran_templates", {}).then((result) => {
      latest = Array.isArray(result.data) ? result.data : null;
      return latest;
    });
  }
  return cached;
}

export function currentAnjuran(station: AnjuranStation, outcome: AnjuranOutcome): string {
  return anjuranFor(station, outcome, latest);
}

export function useAnjuran(station: AnjuranStation, outcome: AnjuranOutcome | null): string {
  const [templates, setTemplates] = useState<AnjuranTemplate[] | null>(null);
  useEffect(() => {
    let live = true;
    void loadAnjuranTemplates().then((rows) => { if (live) setTemplates(rows); });
    return () => { live = false; };
  }, []);
  if (!outcome) return "";
  return anjuranFor(station, outcome, templates);
}
