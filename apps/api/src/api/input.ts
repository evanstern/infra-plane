// Request parsing at the API boundary (FR-012, ADR-0021): a body, a path parameter or a query is
// parsed with a contract schema before any operation runs. A failure throws InputError, which the
// audited wrapper and Hono's onError answer as 400 `bad-input` with the zod issues (paths and
// messages, never input values) in `details`.
import { issueDetails } from "@infra-plane/contracts";
import type { Context } from "hono";
import type { z } from "zod";
import type { ApiEnv } from "../env.js";

type Issues = ReturnType<typeof issueDetails>;

/** A request that does not match its contract schema. */
export class InputError extends Error {
  constructor(
    message: string,
    readonly details: Issues,
  ) {
    super(message);
    this.name = "InputError";
  }
}

export const isInputError = (e: unknown): e is InputError => e instanceof InputError;

/** Marks a body that was present but is not JSON. */
const NOT_JSON = Symbol("not-json");

/**
 * The request body as JSON: `undefined` when it is empty, a marker when it is not JSON. Reading
 * never fails, so a route can record its arguments before it parses.
 */
export const readBody = async (c: Context<ApiEnv>): Promise<unknown> => {
  const text = await c.req.text().catch(() => "");
  if (text.trim() === "") return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return NOT_JSON;
  }
};

/** A raw body as a record, for audit arguments only; anything else is `{}`. */
export const asRecord = (raw: unknown): Record<string, unknown> =>
  raw !== null && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};

/** Parses `value` with `schema` or throws InputError. An empty body counts as `{}`. */
export const parseInput = <S extends z.ZodType>(schema: S, value: unknown): z.output<S> => {
  if (value === NOT_JSON) {
    throw new InputError("request body must be JSON", {
      issues: [{ path: [], message: "body must be JSON" }],
    });
  }
  const parsed = schema.safeParse(value === undefined ? {} : value);
  if (parsed.success) return parsed.data;
  const details = issueDetails(parsed.error);
  const summary = details.issues
    .map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message))
    .join("; ");
  throw new InputError(`request does not match its schema: ${summary}`, details);
};
