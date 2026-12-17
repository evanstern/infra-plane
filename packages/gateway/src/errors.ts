// The gateway's own refusal (spec 171 D4), in place of the app's `GateError`. It carries a contracts
// `ErrorCode`; the app's admin operations map it to a `GateError` with the same code.
import type { ErrorCode } from "@infra-plane/contracts";

export class GatewayError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = "GatewayError";
    this.code = code;
  }
}

export const isGatewayError = (err: unknown): err is GatewayError => err instanceof GatewayError;
