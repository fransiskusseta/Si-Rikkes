import { describe, expect, it } from "vitest";
import { queueChecklistToggle, queueFindingDelete, type DentalOp } from "../../src/lib/dentalQueue";
import type { DentalFinding } from "../../src/lib/clinical/odontogram";

const draft = { code: "karies" as const, location: "gigi" as const, fdi: 16, fillingHasCaries: null };

function tick(findings: DentalFinding[], queue: DentalOp[], inflight: DentalOp | null, code: "karies" | "plak" | "abses", id: string) {
  return queueChecklistToggle(findings, queue, inflight, { ...draft, code }, { localId: id, mutationId: `m-${id}` });
}

describe("dental save queue", () => {
  it("shows every rapid tick immediately and sends them in order", () => {
    let findings: DentalFinding[] = [];
    let queue: DentalOp[] = [];
    for (const [code, id] of [["karies", "local:1"], ["plak", "local:2"], ["abses", "local:3"]] as const) {
      const next = tick(findings, queue, null, code, id);
      findings = next.findings;
      queue = next.queue;
    }
    expect(findings.map((finding) => finding.code)).toEqual(["karies", "plak", "abses"]);
    expect(queue.map((op) => op.kind === "add" ? op.finding.code : op.kind)).toEqual(["karies", "plak", "abses"]);
    const sent: { code: string; version: number }[] = [];
    let version = 4;
    let inflight: DentalOp | null = null;
    while (queue.length > 0) {
      const op = queue[0];
      inflight = op;
      if (op.kind === "add") sent.push({ code: op.finding.code, version });
      version += 1;
      queue = queue.slice(1);
      inflight = null;
    }
    expect(sent).toEqual([
      { code: "karies", version: 4 },
      { code: "plak", version: 5 },
      { code: "abses", version: 6 },
    ]);
    expect(inflight).toBeNull();
  });

  it("cancels an unsent tick when it is cleared, and still queues a delete once the save has started", () => {
    const added = tick([], [], null, "karies", "local:1");
    const cleared = tick(added.findings, added.queue, null, "karies", "local:2");
    expect(cleared.findings).toEqual([]);
    expect(cleared.queue).toEqual([]);

    const inflight = added.queue[0];
    const waiting = queueChecklistToggle(added.findings, [], inflight, draft, { localId: "local:9", mutationId: "m-9" });
    expect(waiting.findings).toEqual([]);
    expect(waiting.queue).toHaveLength(1);
    expect(waiting.queue[0]).toMatchObject({ kind: "delete", serverId: null, code: "karies", fdi: 16 });

    const stored: DentalFinding = { ...added.findings[0], id: "server-1" };
    const removed = queueFindingDelete([stored], [], null, "server-1", "m-del");
    expect(removed.findings).toEqual([]);
    expect(removed.queue[0]).toMatchObject({ kind: "delete", serverId: "server-1" });
  });
});
