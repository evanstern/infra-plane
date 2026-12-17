// Gateway guard port (ADR-0127 decision 6, spec 173 D6): the one question the gateway asks of the
// guard, declared structurally so the gateway never imports core code. The app passes it its guard
// chain, which satisfies this shape. Without a port, nothing is screened and behaviour is as
// before. The guard only raises the bar: a block refuses a relayed result, a flag marks it.
import type {
  GuardDecisionValue,
  GuardOrigin,
  GuardReason,
  GuardSpan,
  GuardStage,
} from "@infra-plane/contracts";

export interface GatewayGuardRequest {
  readonly stage: GuardStage;
  readonly text: string;
  readonly origin: GuardOrigin;
  readonly tool?: string;
}

export interface GatewayGuardVerdict {
  readonly decision: GuardDecisionValue;
  readonly reasons: readonly GuardReason[];
  readonly spans: readonly GuardSpan[];
  readonly adapter: string;
  readonly ms: number;
}

export interface GatewayGuardPort {
  check(req: GatewayGuardRequest): Promise<GatewayGuardVerdict>;
}
