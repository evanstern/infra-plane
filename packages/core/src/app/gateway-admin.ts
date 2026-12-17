// The upstream registry as the app sees it (spec 171 D2, D4): the gateway package raises its own
// `GatewayError`; the app speaks `GateError`. This wraps a `GatewayAdminPort` so every refusal the
// gateway raises reaches the operations, the HTTP API and the audit as the same `GateError` code it
// carried before the move.
import { GateError, type GateErrorCode } from "../domain/plan.js";
import {
  type GatewayAdminPort,
  type GatewayBundleAdminPort,
  isGatewayRefusal,
} from "../ports/tool-gateway.js";

const mapped = (err: unknown): unknown =>
  isGatewayRefusal(err) ? new GateError(err.code as GateErrorCode, err.message) : err;

const guard =
  <A extends unknown[], R>(fn: (...args: A) => Promise<R>) =>
  async (...args: A): Promise<R> => {
    try {
      return await fn(...args);
    } catch (err) {
      throw mapped(err);
    }
  };

export const withGateErrors = (port: GatewayAdminPort): GatewayAdminPort => ({
  list: guard(() => port.list()),
  get: guard((name) => port.get(name)),
  set: guard((actor, name, fields, expectedVersion) =>
    port.set(actor, name, fields, expectedVersion),
  ),
  disable: guard((actor, name, expectedVersion) => port.disable(actor, name, expectedVersion)),
  enable: guard((actor, name, expectedVersion) => port.enable(actor, name, expectedVersion)),
  reset: guard((actor, name, expectedVersion) => port.reset(actor, name, expectedVersion)),
  check: guard((name) => port.check(name)),
});

/** The bundle registry with the same error mapping (spec 178 D1). */
export const withBundleGateErrors = (port: GatewayBundleAdminPort): GatewayBundleAdminPort => ({
  list: guard(() => port.list()),
  get: guard((name) => port.get(name)),
  set: guard((actor, name, fields, expectedVersion) =>
    port.set(actor, name, fields, expectedVersion),
  ),
  disable: guard((actor, name, expectedVersion) => port.disable(actor, name, expectedVersion)),
  enable: guard((actor, name, expectedVersion) => port.enable(actor, name, expectedVersion)),
  reset: guard((actor, name, expectedVersion) => port.reset(actor, name, expectedVersion)),
});
