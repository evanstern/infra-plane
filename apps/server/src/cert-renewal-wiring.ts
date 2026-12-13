// Certificate renewal wiring (spec 111, ADR-0094): the cert-renewal port IP_CERT_RENEWAL names, or
// null when it is unset. `file` runs the entries of IP_CERT_RENEWAL_FILE over the host-command port
// (the runbook accounts of host access; IP_RUNBOOK_COMMANDS); `fake` is the demo's, one entry on the
// demo's expiring certificate. The core sees only CertRenewalPort.
import type { CertRenewalPort, HostCommandPort } from "@infra-plane/core";
import { createDemoCertRenewal, type FakeExpiry } from "@infra-plane/expiry-fake";
import { createCommandCertRenewal } from "@infra-plane/host-ssh";
import type { Config } from "./config.js";

export interface CertRenewalWiringOptions {
  readonly clock: () => Date;
  /** The host-command port the `file` mode runs over. */
  readonly hostCommand: HostCommandPort | null;
  /** The fake expiry sources; the demo renewal moves a date in the first. */
  readonly expiryFakes: readonly FakeExpiry[];
}

export const buildCertRenewal = (
  config: Config,
  options: CertRenewalWiringOptions,
): CertRenewalPort | null => {
  const cr = config.certRenewal;
  if (cr === null) return null;
  if (cr.source === "fake") {
    const fake = options.expiryFakes[0];
    if (!fake)
      throw new Error("IP_CERT_RENEWAL=fake needs the fake expiry source (IP_EXPIRY=fake)");
    return createDemoCertRenewal({ expiry: fake, clock: options.clock });
  }
  if (!options.hostCommand) {
    throw new Error("IP_CERT_RENEWAL=file needs the host-command port (IP_RUNBOOK_COMMANDS)");
  }
  return createCommandCertRenewal({
    entries: cr.entries,
    hostCommand: options.hostCommand,
    clock: options.clock,
  });
};
