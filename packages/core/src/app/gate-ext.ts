// The ext action family (spec 078, ADR-0071): `ext.call` runs one `change` pass-through tool of an
// MCP server behind the gateway, after an operator approved the plan. Plan time checks that the
// tool is offered as `change` and that the arguments fit the server's input schema, and stores the
// server, tool and arguments as a JSON preview. The fingerprint holds a hash of the arguments and
// whether the tool is still offered, so a tool the operator turned off, or the policy now blocks,
// makes the plan invalid. Apply calls the tool once through the gateway relay; infra-plane declares
// no inverse and takes no snapshot ("cannot be undone by infra-plane").
import { createHash } from "node:crypto";
import {
  type DeployPreview,
  type ExtCallOutcome,
  type ExtCallRequest,
  extOperationId,
} from "@infra-plane/contracts";
import { canonicalJson } from "../domain/audit.js";
import {
  type ExtFingerprint,
  extDriftFields,
  type PlanFingerprint,
} from "../domain/fingerprint.js";
import {
  type ExtPlanTarget,
  GateError,
  isExtTarget,
  newStep,
  type PlanRecord,
  type PlanStep,
} from "../domain/plan.js";
import { redact, redactSecrets } from "../domain/redact.js";
import { isToolGatewayUnavailable, type ToolGatewayPort } from "../ports/tool-gateway.js";
import { validateAgainstSchema } from "./ext-arguments.js";
import type {
  ActionFamily,
  GateKit,
  PlanInput,
  PlannedChange,
  TargetCounterRef,
} from "./gate-family.js";
import { storeResultLine } from "./gate-family.js";

/** What the family needs of the gateway; late-bound because the gateway is built after the gate. */
export interface ExtGateOptions {
  readonly gateway: () => ToolGatewayPort | undefined;
}

const counterRef = (server: string, tool: string): TargetCounterRef => ({
  id: `urn:infra-plane:target-counter:ext:${encodeURIComponent(server)}:${encodeURIComponent(tool)}`,
  target: { kind: "ext", server, tool },
});

const sha = (v: unknown): string => createHash("sha256").update(canonicalJson(v)).digest("hex");

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export const createExtFamily = (kit: GateKit, opts: ExtGateOptions): ActionFamily => {
  const need = () => {
    const g = opts.gateway();
    if (!g) throw new GateError("unsupported", "the MCP gateway is not configured");
    return g;
  };

  const targetOf = (plan: PlanRecord): ExtPlanTarget => {
    if (!isExtTarget(plan.target)) throw new Error(`plan ${plan.id} is not an ext plan`);
    return plan.target;
  };

  const offeredAsChange = async (server: string, tool: string) => {
    const e = (await need().extCatalog()).entries.find(
      (x) => x.server === server && x.tool === tool,
    );
    return e !== undefined && e.state === "offered" && e.effect === "change" ? e : null;
  };

  return {
    noun: "pass-through tool",
    owns: (action) => action === "ext.call",

    async plan(input: PlanInput): Promise<PlannedChange> {
      const p = input.params ?? {};
      const server = typeof p.server === "string" ? p.server : "";
      const tool = typeof p.tool === "string" ? p.tool : "";
      const args = isObj(p.arguments) ? p.arguments : {};
      const surface = p.surface === "mcp" ? "mcp" : "assistant";
      if (server === "" || tool === "") {
        throw new GateError("bad-input", "ext.call takes params.server and params.tool");
      }
      const entry = await offeredAsChange(server, tool);
      if (!entry)
        throw new GateError("ext.not_offered", "That tool is not offered as a change tool.");
      const issues = entry.inputSchema ? validateAgainstSchema(entry.inputSchema, args) : [];
      if (issues.length > 0) throw new GateError("ext.arguments_invalid", issues.join("; "));
      const counter = await kit.ensureCounter(counterRef(server, tool));
      const shown = redact({ server, tool, arguments: args });
      const text = redactSecrets(JSON.stringify(shown, null, 2));
      const preview: DeployPreview = {
        kind: "ext-call",
        ok: true,
        text: text.slice(0, 200_000),
        error: null,
        truncated: text.length > 200_000,
      };
      const name = extOperationId(server, tool);
      const safeArgs = redact(args) as Record<string, unknown>;
      return {
        target: { kind: "ext", server, tool, name, vmid: null },
        vmid: null,
        params: { server, tool, arguments: safeArgs, surface },
        steps: [newStep(0, "ext.call", { server, tool, argsSha256: sha(args), surface })],
        fingerprint: { server, tool, argsSha256: sha(args), offered: true, targetCounter: counter },
        destructive: false,
        brief: {
          title: `Call ${tool} on ${server}`,
          sentence: `Calls the tool ${tool} of the MCP server ${server} once, through the gateway.`,
          facts: [
            { label: "Tool", value: tool },
            { label: "Server", value: server },
            {
              label: "Arguments",
              value:
                Object.keys(safeArgs).length === 0
                  ? "None"
                  : `${Object.keys(safeArgs).length} given`,
              ...(Object.keys(safeArgs).length > 0
                ? { detail: Object.keys(safeArgs).join(", ") }
                : {}),
            },
            { label: "Cannot be undone", value: "infra-plane cannot undo what that server does" },
          ],
        },
        expectedResult:
          `The tool ${tool} of the MCP server ${server} is called once through the gateway with the arguments shown. ` +
          "infra-plane cannot undo what that server then does, and takes no snapshot first.",
        previews: [preview],
      };
    },

    counterOf(plan) {
      const t = targetOf(plan);
      return counterRef(t.server, t.tool);
    },

    async currentFingerprint(plan): Promise<PlanFingerprint | null> {
      const t = targetOf(plan);
      const planned = plan.fingerprint as ExtFingerprint;
      let offered = false;
      try {
        offered = (await offeredAsChange(t.server, t.tool)) !== null;
      } catch {
        offered = false;
      }
      return {
        server: t.server,
        tool: t.tool,
        argsSha256: planned.argsSha256,
        offered,
        targetCounter: await kit.readCounter(counterRef(t.server, t.tool)),
      };
    },

    driftFields: (planned, current) =>
      extDriftFields(planned as ExtFingerprint, current as ExtFingerprint | null),

    async runStep(plan, step: PlanStep) {
      const t = targetOf(plan);
      const taskRef = `ext:${t.server}:${t.tool}`;
      await kit.setStep(plan.id, step.index, { status: "running", startedAt: kit.iso() });
      const finish = async (
        status: PlanStep["status"],
        text: string,
      ): Promise<PlanStep["status"]> => {
        const line = redactSecrets(text).slice(0, 500);
        await storeResultLine(kit, plan, step, taskRef, line);
        await kit.setStep(plan.id, step.index, {
          status,
          taskRef,
          endedAt: kit.iso(),
          message: line,
        });
        return status;
      };
      const params = plan.params as { arguments?: unknown; surface?: unknown };
      const request: ExtCallRequest = {
        actor: plan.requestedBy,
        surface: params.surface === "mcp" ? "mcp" : "assistant",
        server: t.server,
        tool: t.tool,
        arguments: isObj(params.arguments) ? params.arguments : {},
        planId: plan.id,
      };
      let out: ExtCallOutcome;
      try {
        out = await need().callExt(request);
      } catch (e) {
        // The gateway could not be reached (spec 171 D8): the run fails with the code, and the
        // write is not retried.
        if (isToolGatewayUnavailable(e)) return finish("failed", `${e.code}: ${e.message}`);
        return finish("unknown", `the call did not finish: ${kit.errText(e)}`);
      }
      if (!out.ok) return finish("failed", `${out.code}: ${out.message}`);
      if (out.rendered.isError)
        return finish("failed", "the server reported an error for this call");
      return finish(
        "succeeded",
        "the tool was called once; its answer is in the audit log's gateway entry",
      );
    },
  };
};
