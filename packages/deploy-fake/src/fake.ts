// In-memory deploy runner (spec 058): serves the contract suite, the tests of the layers above and
// the demo. It runs no process and touches no host. Its events, previews and failures are scripted,
// and its control methods change them out of band, like an operator changing a playbook would.
import {
  createDeployRedactor,
  type DeployPreview,
  type DeployPreviewKind,
  type DeployRequest,
  type DeployResult,
  type DeployRunnerDescription,
  type DeployRunnerPort,
  PortError,
  type RunnerEvent,
  type RunnerEventSink,
} from "@infra-plane/core";

export type FakeEventKind = RunnerEvent["kind"];

export interface FakeScriptEvent {
  readonly kind: FakeEventKind;
  readonly text: string;
}

export interface FakeDeployRunnerSeed {
  /** The runner id from configuration. */
  readonly id: string;
  /** The previews it offers. Default compose-diff and check-diff. */
  readonly previews?: readonly DeployPreviewKind[];
  /** The events a deploy streams, in order. Default a short ansible-like run. */
  readonly script?: readonly FakeScriptEvent[];
  /**
   * Text of each preview it makes itself (check-diff, dry-run). A function decides from the
   * request, so a demo can report a stack in sync once it runs the declared revision.
   */
  readonly previewText?: Partial<
    Record<DeployPreviewKind, string | ((req: DeployRequest) => string)>
  >;
  /** Values it redacts from everything it emits, as a real runner redacts its env values. */
  readonly secrets?: readonly string[];
  /** Pause between events, so a demo streams visibly. Default 0. */
  readonly eventDelayMs?: number;
  readonly now?: () => Date;
}

export interface FakeDeployRunner extends DeployRunnerPort {
  /** Every deploy requested, in order. */
  readonly deploys: readonly DeployRequest[];
  /** Every preview requested, in order. */
  readonly previewCalls: readonly {
    readonly req: DeployRequest;
    readonly kind: DeployPreviewKind;
  }[];
  setScript(script: readonly FakeScriptEvent[]): void;
  /** While set, every deploy ends failed with this message after its first event. Null clears it. */
  failDeploys(message: string | null): void;
  /** While set, the preview of `kind` fails with this reason. Null clears it. */
  failPreview(kind: DeployPreviewKind, reason: string | null): void;
  /** While on, `deploy` and `preview` throw Unreachable. */
  setUnreachable(on: boolean): void;
  /**
   * Makes the next deploys wait after `afterEvents` events until the returned function is called,
   * so a test can read a half-streamed log. Clears itself once released.
   */
  hold(afterEvents: number): () => void;
}

const DEFAULT_SCRIPT: readonly FakeScriptEvent[] = [
  { kind: "task-start", text: "TASK [pull images]" },
  { kind: "changed", text: "pulled the images of the stack" },
  { kind: "task-start", text: "TASK [start services]" },
  { kind: "ok", text: "web is up" },
  { kind: "ok", text: "worker is up" },
];

const DEFAULT_PREVIEW_TEXT: Readonly<Partial<Record<DeployPreviewKind, string>>> = {
  "check-diff": "--- before\n+++ after\n@@ web @@\n-image: web:1\n+image: web:2\n",
  "dry-run": "would pull 2 images and recreate 2 services\n",
};

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export const createFakeDeployRunner = (seed: FakeDeployRunnerSeed): FakeDeployRunner => {
  const previews: readonly DeployPreviewKind[] = seed.previews ?? ["compose-diff", "check-diff"];
  const now = seed.now ?? (() => new Date());
  const redact = createDeployRedactor({ values: seed.secrets ?? [] });
  let script: readonly FakeScriptEvent[] = seed.script ?? DEFAULT_SCRIPT;
  let failing: string | null = null;
  const previewFailures = new Map<DeployPreviewKind, string>();
  let unreachable = false;
  let holdAt: { after: number; gate: Promise<void> } | null = null;
  const deploys: DeployRequest[] = [];
  const previewCalls: { req: DeployRequest; kind: DeployPreviewKind }[] = [];

  const guard = (deadline: Date): void => {
    if (deadline.getTime() <= now().getTime()) {
      throw new PortError("Unreachable", `${seed.id} was called past its deadline`);
    }
    if (unreachable) throw new PortError("Unreachable", `${seed.id} cannot be reached`);
  };

  return {
    deploys,
    previewCalls,
    describe(): DeployRunnerDescription {
      return { id: seed.id, kind: "fake", previews: [...previews] };
    },
    commandLine(req) {
      return redact(`${seed.id} ${req.kind} ${req.host}/${req.stack} at ${req.revision}`);
    },
    setScript(next) {
      script = next;
    },
    failDeploys(message) {
      failing = message;
    },
    failPreview(kind, reason) {
      if (reason === null) previewFailures.delete(kind);
      else previewFailures.set(kind, reason);
    },
    setUnreachable(on) {
      unreachable = on;
    },
    hold(afterEvents) {
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      holdAt = { after: afterEvents, gate };
      return () => {
        release();
        if (holdAt?.gate === gate) holdAt = null;
      };
    },

    async preview(req, kind, deadline): Promise<DeployPreview> {
      guard(deadline);
      if (kind === "compose-diff") {
        throw new PortError("Unsupported", "compose-diff is made by the core");
      }
      if (!previews.includes(kind)) {
        throw new PortError("Unsupported", `${seed.id} offers no ${kind} preview`);
      }
      previewCalls.push({ req, kind });
      const reason = previewFailures.get(kind);
      if (reason !== undefined) {
        return { kind, ok: false, text: "", error: redact(reason), truncated: false };
      }
      const given = seed.previewText?.[kind];
      const text =
        (typeof given === "function" ? given(req) : given) ?? DEFAULT_PREVIEW_TEXT[kind] ?? "";
      return { kind, ok: true, text: redact(text), error: null, truncated: false };
    },

    async deploy(req, onEvent: RunnerEventSink, deadline): Promise<DeployResult> {
      guard(deadline);
      deploys.push(req);
      let seq = 0;
      const emit = async (kind: FakeEventKind, text: string): Promise<void> => {
        await onEvent({ seq: seq++, at: now().toISOString(), kind, text: redact(text) });
        if (seed.eventDelayMs) await sleep(seed.eventDelayMs);
        if (holdAt && seq === holdAt.after) await holdAt.gate;
      };
      const timedOut = (): DeployResult => ({
        outcome: "failed",
        message: `${seed.id} ran past its deadline`,
        exitCode: null,
        timedOut: true,
      });
      if (failing !== null) {
        const head = script.slice(0, 1);
        for (const e of head) await emit(e.kind, e.text);
        await emit("failed", failing);
        return {
          outcome: "failed",
          message: redact(`${req.stack} was not deployed: ${failing}`),
          exitCode: 2,
          timedOut: false,
        };
      }
      for (const e of script) {
        if (deadline.getTime() <= now().getTime()) return timedOut();
        await emit(e.kind, e.text);
      }
      return {
        outcome: "succeeded",
        message: `${req.kind === "rollback" ? "rolled back" : "deployed"} ${req.stack} at ${req.revision}`,
        exitCode: 0,
        timedOut: false,
      };
    },
  };
};
