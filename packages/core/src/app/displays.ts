// Display blocks of a turn (spec 039, ADR-0024). A `show` request names a handle; the block is
// built here from the stored, redacted result of the step that handle belongs to. Nothing the
// model wrote reaches a payload except the optional caption.
import type { DisplayPart } from "@infra-plane/contracts";
import type { ToolCallRecord } from "../domain/answer.js";
import { diffRefusal, projectDiff, resolveKind } from "./operations/display-kinds.js";
import type { OperationRegistry } from "./operations/registry.js";
import type { AnyOperation } from "./operations/types.js";
import { DisplayInputError, type DisplayRequest, type DisplaySource } from "./operations/types.js";

/** The source of a display, or null when the operation has no display or nothing was stored. */
export const makeDisplaySource = (input: {
  readonly op: AnyOperation | undefined;
  readonly handle: string;
  readonly callId: string;
  readonly arguments: unknown;
  readonly result: unknown;
  readonly asOf: string;
}): DisplaySource | null => {
  const { op } = input;
  if (!op?.display || input.result === undefined || input.result === null) return null;
  const parsed = op.input.safeParse(input.arguments);
  const target = op.evidence && parsed.success ? op.evidence.target(parsed.data) : null;
  return {
    handle: input.handle,
    callId: input.callId,
    operation: op.id,
    arguments: input.arguments,
    result: input.result,
    asOf: input.asOf,
    title: target ? `${op.id} · ${target}` : op.id,
    display: op.display,
  };
};

/** The sources a list of stored steps offers, by the handles their results got. */
export const displaySourcesOf = (
  registry: OperationRegistry,
  steps: readonly ToolCallRecord[],
  /** This turn's pass-through operations: not in the static registry (spec 078). */
  extOperations: readonly AnyOperation[] = [],
): DisplaySource[] =>
  steps.flatMap((s) => {
    if (s.state !== "succeeded" || s.handle === null || s.asOf === undefined) return [];
    const src = makeDisplaySource({
      op: registry.get(s.operation) ?? extOperations.find((o) => o.id === s.operation),
      handle: s.handle,
      callId: s.callId,
      arguments: s.arguments,
      result: s.result,
      asOf: s.asOf,
    });
    return src ? [src] : [];
  });

/**
 * The blocks for a turn's requests, in the order asked. A request whose handle has no source
 * (its result got no handle, or the options no longer fit) shows nothing.
 */
export const buildDisplays = (
  requests: readonly DisplayRequest[],
  sources: readonly DisplaySource[],
): DisplayPart[] => {
  const byHandle = new Map(sources.map((s) => [s.handle, s]));
  const parts: DisplayPart[] = [];
  for (const req of requests) {
    const src = byHandle.get(req.handle);
    if (!src) continue;
    const left =
      req.kind === "diff" && req.against !== undefined ? byHandle.get(req.against) : null;
    if (req.kind === "diff" && (!left || diffRefusal(src, left) !== null)) continue;
    const kind = req.kind === "diff" ? "diff" : resolveKind(src.display, req.kind, src.result).kind;
    const options = {
      ...(req.columns ? { columns: req.columns } : {}),
      ...(req.filter ? { filter: req.filter } : {}),
    };
    try {
      const out =
        left && kind === "diff"
          ? projectDiff(left, src)
          : src.display.project(src.result, options, kind);
      parts.push({
        id: `display-${req.callId}`,
        kind,
        handle: src.handle,
        caption: req.caption ?? src.title,
        payload: out.payload,
        cap: out.cap,
        fallbackText: out.fallbackText,
        asOf: src.asOf,
        openFullSize: src.display.openFullSize?.(src.arguments, options) ?? null,
      } as DisplayPart);
    } catch (err) {
      if (!(err instanceof DisplayInputError)) throw err;
    }
  }
  return parts;
};
