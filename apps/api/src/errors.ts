// The HTTP surface's one way to answer an error (FR-004, ADR-0021): a contract envelope whose
// status is the registry's status for its code. A PortError that escapes an operation is mapped
// to a registry code here, and only here, for the API.
import { type ErrorCode, errorEnvelope, statusOf } from "@infra-plane/contracts";
import {
  isAlertsError,
  isPortError,
  isTimelineError,
  NodeViewError,
  type PortError,
  VmViewError,
} from "@infra-plane/core";
import type { Context, ErrorHandler, NotFoundHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { isInputError } from "./api/input.js";

/** Answers the registry status with the envelope body. `message` defaults to the code's sentence. */
export const sendError = (
  c: Context,
  code: ErrorCode,
  message?: string,
  details?: unknown,
): Response => c.json(errorEnvelope(code, message, details), statusOf(code));

/** The registry code for a PortError that no route translated into a gate refusal. */
export const portErrorCode = (err: PortError): ErrorCode => {
  switch (err.code) {
    case "Unreachable":
      return "unreachable";
    case "NotFound":
      return "not-found";
    case "Forbidden":
      return "forbidden";
    case "Invalid":
      return "bad-input";
    case "Conflict":
    case "Exists":
    case "VersionConflict":
      return "stale-version";
    case "Unsupported":
      return "unsupported";
  }
};

/**
 * Hono's onError: an escaped PortError answers its mapped code, anything else 500 `internal`.
 * Both send the code's fixed message; the cause is logged, never sent (ADR-0002).
 */
export const onError: ErrorHandler = (err, c) => {
  if (err instanceof HTTPException) return err.getResponse();
  if (isInputError(err)) return sendError(c, "bad-input", err.message, err.details);
  if (isTimelineError(err)) return sendError(c, err.code, err.message);
  if (err instanceof VmViewError) return sendError(c, err.code, err.message);
  if (err instanceof NodeViewError) return sendError(c, err.code, err.message);
  if (isAlertsError(err)) return sendError(c, err.code, err.message);
  console.error(err);
  return sendError(c, isPortError(err) ? portErrorCode(err) : "internal");
};

export const notFound: NotFoundHandler = (c) => sendError(c, "not-found");
