// A scriptable CertRenewalPort for gate tests (spec 111): it records every run, answers from a
// script, and (by default) moves the covered stub expiry item's not-after like a renewal would.
import {
  CERT_RENEWAL_TIMEOUT_DEFAULT_SEC,
  type CertRenewalPort,
  type CertRenewalResult,
  type CertRenewalTarget,
  PortError,
  renewalPreviewText,
} from "../../src/index.js";
import type { StubExpiry } from "./stub-expiry.js";

export interface StubCertRenewal extends CertRenewalPort {
  readonly runs: string[];
  readonly entries: Map<string, CertRenewalTarget>;
  /** What the next renewal returns; the default is renew and reload exiting 0. */
  steps: CertRenewalResult["steps"] | null;
  /** When true (default) a renewal that exits 0 moves the item's not-after to `moveTo`. */
  effect: boolean;
  moveTo: Date;
  /** Makes renew throw this. */
  failWith: PortError | null;
}

export const createStubCertRenewal = (
  expiry: StubExpiry,
  entry: Partial<CertRenewalTarget> & Pick<CertRenewalTarget, "id" | "item">,
  moveTo: Date,
): StubCertRenewal => {
  const entries = new Map<string, CertRenewalTarget>([
    [
      entry.id,
      {
        host: "vm:101",
        account: "runbook",
        renew: ["certbot", "renew"],
        reload: ["systemctl", "reload", "nginx"],
        timeoutSec: CERT_RENEWAL_TIMEOUT_DEFAULT_SEC,
        ...entry,
      },
    ],
  ]);
  const stub: StubCertRenewal = {
    kind: "stub",
    runs: [],
    entries,
    steps: null,
    effect: true,
    moveTo,
    failWith: null,
    targets: () => [...entries.values()],
    async preview(id) {
      const t = entries.get(id);
      if (!t) throw new PortError("NotFound", "no such renewal entry");
      return renewalPreviewText(t);
    },
    async renew(id) {
      const t = entries.get(id);
      if (!t) throw new PortError("NotFound", "no such renewal entry");
      if (stub.failWith) throw stub.failWith;
      stub.runs.push(id);
      const steps = stub.steps ?? [
        { name: "renew" as const, exitCode: 0, outputTail: "ok" },
        ...(t.reload ? [{ name: "reload" as const, exitCode: 0, outputTail: "" }] : []),
      ];
      if (stub.effect && steps.every((s) => s.exitCode === 0)) {
        expiry.items = expiry.items.map((i) =>
          i.id === t.item ? { ...i, notAfter: stub.moveTo } : i,
        );
      }
      return { steps };
    },
  };
  return stub;
};
