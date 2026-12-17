// Guard port (spec 175 D5): the one question the gateway asks of a content guard. The port is
// declared here with the shape the guard task (TASK-202) declares, so the two merge to one
// declaration. It is optional: without a port nothing is checked, as before. The gateway calls it
// at stage `tool_result` for the text of each input request an upstream hands back to the caller;
// a `block` replaces the reply with the `guard.blocked` refusal.

export type GatewayGuardStage = string;

export interface GatewayGuardRequest {
  readonly stage: GatewayGuardStage;
  readonly text: string;
  /** Where the text came from, e.g. `upstream:<name>`. */
  readonly origin: string;
  readonly tool?: string;
}

export interface GatewayGuardResult {
  readonly decision: "pass" | "flag" | "block";
  readonly reasons: readonly string[];
  readonly spans: readonly unknown[];
  readonly adapter: string;
  readonly ms: number;
}

export interface GatewayGuardPort {
  check(req: GatewayGuardRequest): Promise<GatewayGuardResult>;
}
