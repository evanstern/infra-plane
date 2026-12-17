// Test-only `record` operations (spec 040 decision 8). They are built here and registered only in
// tests; the production registry holds none. A "record" is a string in an in-memory set.
import { z } from "zod";
import {
  createRegistry,
  defineOperation,
  operationRegistry,
  type ToolSet,
} from "../../src/app/operations/index.js";

export const makeRecordOps = () => {
  const stored = new Set<string>();
  const input = z.object({ ids: z.array(z.string()).min(1), until: z.string() });
  /** Reason required, has an inverse. */
  const testSnooze = defineOperation({
    id: "test_snooze",
    description: "Snoozes test records until a time.",
    input,
    effect: "record",
    preview: async (_ctx, a) => ({
      summary: `Snooze ${a.ids.length} test records until ${a.until}?`,
      reasonRequired: true,
      records: a.ids.map((id) => ({
        kind: "test-record",
        id,
        label: `Record ${id}`,
        state: "open",
      })),
    }),
    inverse: { operation: "test_unsnooze", input: (a) => ({ ids: a.ids }) },
    run: async (_ctx, a) => {
      for (const id of a.ids) stored.add(id);
      return { snoozed: a.ids };
    },
  });
  const testUnsnooze = defineOperation({
    id: "test_unsnooze",
    description: "Undoes test_snooze.",
    input: z.object({ ids: z.array(z.string()) }),
    effect: "record",
    run: async (_ctx, a) => {
      for (const id of a.ids) stored.delete(id);
      return { unsnoozed: a.ids };
    },
  });
  /** No reason needed, no inverse. */
  const testLabel = defineOperation({
    id: "test_label",
    description: "Labels a test record.",
    input: z.object({ id: z.string(), label: z.string() }),
    effect: "record",
    preview: async (_ctx, a) => ({
      summary: `Label ${a.id} as ${a.label}?`,
      reasonRequired: false,
      records: [{ kind: "test-record", id: a.id, label: `Record ${a.id}` }],
    }),
    run: async (_ctx, a) => {
      stored.add(`${a.id}:${a.label}`);
      return { labelled: a.id };
    },
  });
  /** A record operation that declares no preview. */
  const testNoPreview = defineOperation({
    id: "test_no_preview",
    description: "A record operation with no preview.",
    input: z.object({}),
    effect: "record",
    run: async () => {
      stored.add("no-preview");
      return {};
    },
  });
  /** A record operation that starts a run (spec 053): marked "run", answers the run's page. */
  const testRun = defineOperation({
    id: "test_run",
    description: "Starts a test run.",
    input: z.object({ subject: z.string() }),
    effect: "record",
    mark: "run",
    preview: async (_ctx, a) => ({
      summary: `Start an investigation of ${a.subject}?`,
      reasonRequired: false,
      records: [{ kind: "agent-run", id: a.subject, label: a.subject, state: "starts a run" }],
    }),
    run: async (_ctx, a) => {
      stored.add(`run:${a.subject}`);
      return { runId: "run_test", href: "/agents/runs/run_test" };
    },
  });
  /** A direct record operation (spec 179): a proposal the operator decides later; no confirmation. */
  const testDirect = defineOperation({
    id: "test_direct",
    description: "Files a proposal.",
    input: z.object({ text: z.string() }),
    effect: "record",
    direct: true,
    audit: { args: (a) => ({ chars: a.text.length }) },
    run: async (_ctx, a) => {
      stored.add(`direct:${a.text}`);
      return { filed: true };
    },
  });
  const registry = createRegistry([
    ...operationRegistry.list,
    testSnooze,
    testUnsnooze,
    testLabel,
    testNoPreview,
    testRun,
    testDirect,
  ]);
  const toolSet: ToolSet = {
    id: "chat.test-records",
    operations: [
      "list_vms",
      "test_snooze",
      "test_label",
      "test_no_preview",
      "test_run",
      "test_direct",
    ],
  };
  return { stored, registry, toolSet };
};
