import type {
  DeploysResponse,
  ImageUpdateView,
  LogStoreView,
  ReconcileView,
  RuntimeHostState,
  StackDetail,
} from "@infra-plane/contracts";

/** What the stack layout route hands its tab routes through the outlet context. */
export interface StackLayoutData {
  host: RuntimeHostState;
  detail: StackDetail;
  /** The VM the host runs on, when the inventory knows it. */
  vm: { vmid: number; name: string; node: string } | null;
  /** `<host>/<stack>`. */
  key: string;
  /** The log store (spec 061); absent or null when none is configured, and the tab reads the runtime. */
  logStore?: LogStoreView | null;
  /** The stack's deploys and the runner that serves it (spec 058); null when the read failed. */
  deploys?: DeploysResponse | null;
  /** The stack's reconcile switch (spec 073); null when drift checks are not configured. */
  reconcile?: ReconcileView | null;
  /** The stack's pending image updates (spec 075); null where no image-update source is configured. */
  updates?: readonly ImageUpdateView[] | null;
}
