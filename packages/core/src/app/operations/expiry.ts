// Expiry operations (spec 065 D11, ADR-0044): list_expiry reads the newest expiry reading with
// states, and is offered to agents when a source is configured. expiry_windows_set changes only
// infra-plane's own `expiry-windows` record (never a source), is a `record` operation an operator
// confirms, and stays out of every agent set (OPERATOR_ONLY_OPERATIONS). It declares a preview and
// an inverse; a stale version is `expiry.conflict`.
import {
  EXPIRY_KINDS,
  expiryKindSchema,
  expiryWindowsPutRequestSchema,
} from "@infra-plane/contracts";
import { z } from "zod";
import { GateError, isGateError } from "../../domain/plan.js";
import { DAY_MS } from "../expiry/state.js";
import { defineOperation } from "./registry.js";
import {
  type OperationContext,
  type OperationServices,
  type RecordPreview,
  refusalOf,
} from "./types.js";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;
const CONFIGURED = { port: "expiry", feature: "configured" } as const;

const serviceOf = (services: OperationServices) => {
  if (!services.expiry) throw new GateError("unsupported", "No expiry source is configured.");
  return services.expiry;
};

const gated = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (isGateError(err)) throw refusalOf(err);
    throw err;
  }
};

export const listExpiry = defineOperation({
  id: "list_expiry",
  description:
    "Lists what expires next, soonest first: certificates, domains and VPN node keys with their " +
    "Expiry state (valid, expiring, expired), days left, source, the entity they sit on and whether " +
    "the last read failed (stale); and the tunnels with their Check state (up, down, silent). " +
    "Filters: `kind` (certificate, domain, vpn-key, or tunnel for tunnels only), `entity` " +
    "(an entity key such as vm:9001) and `withinDays` (only items that expire inside that many " +
    "days, expired ones included). Also returns the windows in force and each source's status.",
  input: z.object({
    kind: z.union([expiryKindSchema, z.literal("tunnel")]).optional(),
    entity: z.string().min(1).optional().describe("An entity key, for example vm:9001."),
    withinDays: z.number().int().min(0).max(3650).optional(),
  }),
  effect: "read",
  requires: CONFIGURED,
  hints: READ_ONLY,
  audit: {
    target: (a) => ({ kind: a.kind ?? null, entity: a.entity ?? null }),
  },
  evidence: { target: () => "expiry" },
  run: ({ services }, a) =>
    gated(async () => {
      const report = await serviceOf(services).report();
      const now = services.clock().getTime();
      const items = report.items.filter(
        (i) =>
          a.kind !== "tunnel" &&
          (a.kind === undefined || i.kind === a.kind) &&
          (a.entity === undefined || i.entity === a.entity) &&
          (a.withinDays === undefined || Date.parse(i.notAfter) - now <= a.withinDays * DAY_MS),
      );
      const tunnels = report.tunnels.filter(
        (t) =>
          (a.kind === undefined || a.kind === "tunnel") &&
          (a.entity === undefined || t.entity === a.entity),
      );
      return { ...report, items, tunnels };
    }),
});

const windowsPreview = async (
  { services }: OperationContext,
  summary: string,
): Promise<RecordPreview> => {
  const view = await gated(() => serviceOf(services).windows());
  return {
    summary,
    reasonRequired: false,
    records: [
      {
        kind: "expiry-windows",
        id: "expiry-windows",
        label: "Expiry windows",
        state: view.version === null ? "file" : "app",
      },
    ],
  };
};

export const expirySetWindows = defineOperation({
  id: "expiry_windows_set",
  description:
    "Sets the app's expiry windows (a record write; the operator confirms it): per kind " +
    `(${EXPIRY_KINDS.join(", ")}) \`noticeDays\` (an item enters the Inbox) and \`soonDays\` ` +
    "(it moves to This week and a push goes out). Send the fields to override; the rest come " +
    "from the file. An empty `windows` clears the overrides. `expectedVersion` is the version " +
    "that was read, or null when the app holds no override yet. Refused when it is stale " +
    "(expiry.conflict). Undo puts the previous overrides back.",
  input: expiryWindowsPutRequestSchema,
  effect: "record",
  requires: CONFIGURED,
  hints: { readOnly: false, destructive: false, idempotent: false },
  audit: { target: () => ({ windows: "expiry" }) },
  preview: (ctx) => windowsPreview(ctx, "Set the expiry windows"),
  inverse: {
    operation: "expiry_windows_set",
    input: (_a, r) => ({
      expectedVersion: (r as { version?: number | null }).version ?? null,
      windows: (r as { previous?: Record<string, unknown> }).previous ?? {},
    }),
  },
  run: ({ services, actor }, a) =>
    gated(async () => ({
      ...(await serviceOf(services).setWindows(actor, a.windows, a.expectedVersion)),
    })),
});
