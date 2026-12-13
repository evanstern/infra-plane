// Fake certificate renewal adapter (ADR-0094, spec 111): serves the contract suite, the tests of
// the layers above and the demo. It never touches a host. A successful renewal moves the covered
// item's not-after to `renewDays` after the injected clock in the fake expiry source, like a real
// renewal and reload would show on the next probe. Control methods script failures.
import {
  CERT_RENEWAL_TIMEOUT_DEFAULT_SEC,
  type CertRenewalEntry,
  type CertRenewalPort,
  type CertRenewalResult,
  type CertRenewalStep,
  type CertRenewalTarget,
  outputTail,
  PortError,
  renewalPreviewText,
} from "@infra-plane/core";
import type { FakeExpiry } from "./fake.js";

const DAY = 86_400_000;

export interface FakeCertRenewalOptions {
  readonly entries: readonly CertRenewalEntry[];
  /** The fake expiry source whose items a renewal moves. */
  readonly expiry: FakeExpiry;
  /** The injected clock; tests with a fixed clock pass it here. */
  readonly clock?: () => Date;
  /** How far past the clock a renewed item expires. Default 90. */
  readonly renewDays?: number;
  /** Host entities the fake knows; an entry on another host fails with NotFound. Default: all. */
  readonly hosts?: readonly string[];
}

export interface FakeCertRenewal extends CertRenewalPort {
  /** Makes the renew step exit with `code` (and print `output`); null restores exit 0. */
  setRenewExit(id: string, code: number | null, output?: string): void;
  /** Makes the reload step exit with `code`; null restores exit 0. */
  setReloadExit(id: string, code: number | null): void;
  /** While on, the commands exit 0 but the item's not-after does not move (a missing reload). */
  setNoEffect(id: string, on: boolean): void;
  /** While on, renew throws Unreachable. */
  setUnreachable(id: string, on: boolean): void;
  /** The ids of every renewal run, in order. */
  readonly runs: readonly string[];
}

export const createFakeCertRenewal = (opts: FakeCertRenewalOptions): FakeCertRenewal => {
  const clock = opts.clock ?? (() => new Date());
  const days = opts.renewDays ?? 90;
  const held = new Map<string, CertRenewalTarget>(
    opts.entries.map((e) => [
      e.id,
      {
        id: e.id,
        item: e.item,
        host: e.host,
        account: e.account,
        renew: e.renew,
        reload: e.reload ?? null,
        timeoutSec: e.timeoutSec ?? CERT_RENEWAL_TIMEOUT_DEFAULT_SEC,
      },
    ]),
  );
  const renewExit = new Map<string, { code: number; output: string }>();
  const reloadExit = new Map<string, number>();
  const noEffect = new Set<string>();
  const down = new Set<string>();
  const runs: string[] = [];

  const need = (id: string): CertRenewalTarget => {
    const t = held.get(id);
    if (!t) throw new PortError("NotFound", "no such renewal entry");
    if (opts.hosts && !opts.hosts.includes(t.host)) {
      throw new PortError("NotFound", "the host is not a host-access entity");
    }
    return t;
  };

  return {
    kind: "fake",
    runs,
    targets: () => [...held.values()],
    setRenewExit(id, code, output = "") {
      if (code === null) renewExit.delete(id);
      else renewExit.set(id, { code, output });
    },
    setReloadExit(id, code) {
      if (code === null) reloadExit.delete(id);
      else reloadExit.set(id, code);
    },
    setNoEffect(id, on) {
      if (on) noEffect.add(id);
      else noEffect.delete(id);
    },
    setUnreachable(id, on) {
      if (on) down.add(id);
      else down.delete(id);
    },
    async preview(id) {
      return renewalPreviewText(need(id));
    },
    async renew(id, deadline): Promise<CertRenewalResult> {
      const t = need(id);
      if (deadline.getTime() <= clock().getTime()) {
        throw new PortError("Unreachable", "the renewal did not start before its deadline");
      }
      if (down.has(id)) throw new PortError("Unreachable", "the host could not be reached");
      runs.push(id);
      const r = renewExit.get(id) ?? { code: 0, output: "renewed\n" };
      const steps: CertRenewalStep[] = [
        { name: "renew", exitCode: r.code, outputTail: outputTail(r.output) },
      ];
      if (r.code !== 0) return { steps };
      let reloadCode = 0;
      if (t.reload) {
        reloadCode = reloadExit.get(id) ?? 0;
        steps.push({ name: "reload", exitCode: reloadCode, outputTail: "" });
      }
      if (reloadCode === 0 && !noEffect.has(id)) {
        opts.expiry.setNotAfter(t.item, new Date(clock().getTime() + days * DAY));
      }
      return { steps };
    },
  };
};
