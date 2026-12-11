// `show` (spec 039, ADR-0024): the model's one way to ask for a display block. The input is a
// strict object (handle, kind, caption, columns, filter), so a call that carries any data of its
// own is invalid input. The operation reads nothing and writes nothing: it checks the handle
// against the turn's stored tool results and the view options against that result, then records
// a request. The server builds the block from the stored result once the turn's handles are
// final. In `chat.base` only; never in the agent tool set.
import { showInputSchema } from "@infra-plane/contracts";
import { diffRefusal, projectDiff, resolveKind } from "./display-kinds.js";
import { assertOptionsFit } from "./displays.js";
import { defineOperation } from "./registry.js";
import { DisplayInputError, OperationRefusal } from "./types.js";

export const SHOW_OPERATION_ID = "show";

export const show = defineOperation({
  id: SHOW_OPERATION_ID,
  description:
    "Shows the result of an earlier tool call to the operator as a table, entity, log, chart, " +
    "stat, diff or diagram block. " +
    "Pass the handle of that result (for example S1). The block is filled from the stored " +
    "result: you cannot supply rows, values, points, nodes or lines. Optional: kind (table, " +
    "entity, log, chart, stat, diff, diagram; each tool has a default and a few extra kinds), " +
    "caption, columns (table: keys of the result's rows), filter (table: field equals value), " +
    "against (diff: the handle of an earlier result of the same tool; kind diff requires it).",
  input: showInputSchema,
  effect: "read",
  hints: { readOnly: true, destructive: false, idempotent: true },
  audit: {
    target: (a) => ({
      handle: a.handle,
      ...(a.against !== undefined ? { against: a.against } : {}),
    }),
  },
  run: async ({ displays }, input) => {
    if (!displays) {
      throw new OperationRefusal("show is available in a chat turn only", "unsupported");
    }
    const source = displays.lookup(input.handle);
    if (!source) {
      throw new OperationRefusal(
        `no tool result with handle ${input.handle} in this conversation`,
        "not-found",
      );
    }
    if (input.kind === "diff") {
      if (input.against === undefined) {
        throw new OperationRefusal(
          "a diff needs `against`, the handle to compare with",
          "bad-input",
        );
      }
      const left = displays.lookup(input.against);
      const why = diffRefusal(source, left);
      if (why !== null || left === null) {
        throw new OperationRefusal(
          why ?? "no such handle",
          why?.startsWith("no tool result") ? "not-found" : "bad-input",
        );
      }
      projectDiff(left, source);
      displays.request({
        handle: input.handle,
        against: input.against,
        kind: "diff",
        ...(input.caption !== undefined ? { caption: input.caption } : {}),
      });
      return { requested: true, handle: input.handle, kind: "diff", against: input.against };
    }
    if (input.against !== undefined) {
      throw new OperationRefusal("against applies to kind diff only", "bad-input");
    }
    const { kind, supported } = resolveKind(source.display, input.kind, source.result);
    const options = {
      ...(input.columns ? { columns: input.columns } : {}),
      ...(input.filter ? { filter: input.filter } : {}),
    };
    try {
      assertOptionsFit(kind, options);
      source.display.project(source.result, options, kind);
    } catch (err) {
      if (err instanceof DisplayInputError) {
        throw new OperationRefusal(err.message, "bad-input");
      }
      throw err;
    }
    displays.request({
      handle: input.handle,
      kind,
      ...(input.caption !== undefined ? { caption: input.caption } : {}),
      ...options,
    });
    return {
      requested: true,
      handle: input.handle,
      kind,
      ...(input.kind !== undefined && !supported
        ? { note: `${input.kind} is not available for ${source.operation}; using ${kind}` }
        : {}),
    };
  },
});
