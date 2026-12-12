// In-test deploy-runner stub and deploy journal. Core tests cannot import an adapter package, so
// the stack gate tests run against these.
import type { DeployPreviewKind, DeployRecordView, RunnerEventView } from "@infra-plane/contracts";
import type { DeployJournal } from "../../src/app/gate-stack.js";
import type {
  DeployRequest,
  DeployResult,
  DeployRunnerPort,
  RunnerEventSink,
} from "../../src/ports/deploy-runner.js";
import { PortError } from "../../src/ports/errors.js";

export interface StubDeployRunner extends DeployRunnerPort {
  previews: DeployPreviewKind[];
  /** Events a deploy streams: kind and text. */
  script: { kind: RunnerEventView["kind"]; text: string }[];
  /** When set, the deploy ends failed with this message after its script. */
  failWith: string | null;
  /** When set, the deploy throws this port error code instead of running. */
  throwCode: "Unreachable" | "Forbidden" | null;
  previewText: Partial<Record<DeployPreviewKind, string>>;
  /** Previews that come back ok:false with this reason. */
  previewFails: Partial<Record<DeployPreviewKind, string>>;
  readonly deploys: DeployRequest[];
  /** While set, a deploy waits for this to resolve after its first event. */
  gate: Promise<void> | null;
}

export const createStubDeployRunner = (id = "stub-runner"): StubDeployRunner => {
  const r: StubDeployRunner = {
    previews: ["compose-diff", "check-diff"],
    script: [
      { kind: "task-start", text: "TASK [start]" },
      { kind: "ok", text: "web is up" },
    ],
    failWith: null,
    throwCode: null,
    previewText: { "check-diff": "check diff text", "dry-run": "dry run text" },
    previewFails: {},
    deploys: [],
    gate: null,
    describe: () => ({ id, kind: "stub", previews: [...r.previews] }),
    commandLine: (req) => `stub-deploy ${req.host} ${req.stack} ${req.revision}`,
    async preview(_req, kind) {
      if (kind === "compose-diff") throw new PortError("Unsupported", "core makes compose-diff");
      const why = r.previewFails[kind];
      if (why !== undefined) return { kind, ok: false, text: "", error: why, truncated: false };
      return { kind, ok: true, text: r.previewText[kind] ?? "", error: null, truncated: false };
    },
    async deploy(req, onEvent: RunnerEventSink, _deadline): Promise<DeployResult> {
      if (r.throwCode) throw new PortError(r.throwCode, "stub refuses");
      r.deploys.push(req);
      let seq = 0;
      for (const e of r.script) {
        await onEvent({ seq: seq++, at: new Date().toISOString(), kind: e.kind, text: e.text });
        if (seq === 1 && r.gate) await r.gate;
      }
      if (r.failWith !== null) {
        await onEvent({
          seq: seq++,
          at: new Date().toISOString(),
          kind: "failed",
          text: r.failWith,
        });
        return { outcome: "failed", message: r.failWith, exitCode: 2, timedOut: false };
      }
      return {
        outcome: "succeeded",
        message: `deployed ${req.stack}`,
        exitCode: 0,
        timedOut: false,
      };
    },
  };
  return r;
};

export interface MemoryJournal extends DeployJournal {
  records: DeployRecordView[];
}

export const createMemoryJournal = (): MemoryJournal => {
  const records: DeployRecordView[] = [];
  const j: MemoryJournal = {
    records,
    async history(host, stack) {
      return records.filter((r) => r.host === host && r.stack === stack).reverse();
    },
    async begin(input) {
      const rec: DeployRecordView = {
        id: `deploy-${records.length + 1}`,
        host: input.host,
        stack: input.stack,
        revision: input.revision,
        previousRevision: input.previousRevision,
        runnerId: input.runnerId,
        kind: input.kind,
        outcome: "running",
        planId: input.planId,
        actor: input.actor,
        startedAt: input.startedAt,
        finishedAt: null,
        eventCount: 0,
        lastEvents: [],
      };
      records.push(rec);
      return rec;
    },
    async progress(id, change) {
      const i = records.findIndex((r) => r.id === id);
      const cur = records[i];
      if (cur)
        records[i] = { ...cur, eventCount: change.eventCount, lastEvents: [...change.lastEvents] };
    },
    async finish(id, change) {
      const i = records.findIndex((r) => r.id === id);
      const cur = records[i];
      if (cur) {
        records[i] = {
          ...cur,
          outcome: change.outcome,
          finishedAt: change.finishedAt,
          eventCount: change.eventCount,
          lastEvents: [...change.lastEvents],
        };
      }
    },
    async abandon(planId, finishedAt) {
      for (const [i, r] of records.entries()) {
        if (r.planId === planId && r.outcome === "running") {
          records[i] = { ...r, outcome: "failed", finishedAt };
        }
      }
    },
  };
  return j;
};
