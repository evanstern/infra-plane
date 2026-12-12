import type { DeploysResponse, RuntimeHostState, StackDetail } from "@infra-plane/contracts";

/** What the stack layout route hands its tab routes through the outlet context. */
export interface StackLayoutData {
  host: RuntimeHostState;
  detail: StackDetail;
  /** The VM the host runs on, when the inventory knows it. */
  vm: { vmid: number; name: string; node: string } | null;
  /** `<host>/<stack>`. */
  key: string;
  /** The stack's deploys and the runner that serves it (spec 058); null when the read failed. */
  deploys?: DeploysResponse | null;
}
