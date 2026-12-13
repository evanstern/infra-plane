// Demo data for the fake expiry source (spec 065 quickstart): one certificate in each state, a
// domain, a VPN node key and two tunnels, one of them not seen for 45 minutes. Names are
// placeholders (ADR-0002). Dates are relative to the clock at start-up; the control port moves them.
import type { CertRenewalEntry } from "@infra-plane/core";
import { createFakeCertRenewal, type FakeCertRenewal } from "./cert-renewal.js";
import { createFakeExpiry, type FakeExpiry } from "./fake.js";

const DAY = 86_400_000;
const MIN = 60_000;

export const createDemoExpiry = (opts: { clock?: () => Date } = {}): FakeExpiry => {
  const now = (opts.clock ?? (() => new Date()))().getTime();
  const at = (days: number) => new Date(now + days * DAY);
  return createFakeExpiry({
    name: "demo",
    kind: "fake",
    ...(opts.clock ? { clock: opts.clock } : {}),
    items: [
      {
        id: "demo:certificate:wiki.example.internal:443",
        kind: "certificate",
        subject: "wiki.example.internal:443",
        entity: "vm:9001",
        notAfter: at(5.5),
        detail: "CN=wiki.example.internal, issued by Example Internal CA",
      },
      {
        id: "demo:certificate:git.example.internal:443",
        kind: "certificate",
        subject: "git.example.internal:443",
        entity: "vm:9002",
        notAfter: at(20.5),
        detail: "CN=git.example.internal, issued by Example Internal CA",
      },
      {
        id: "demo:certificate:www.example.internal:443",
        kind: "certificate",
        subject: "www.example.internal:443",
        entity: null,
        notAfter: at(75.5),
        detail: "CN=www.example.internal, issued by Example Internal CA",
      },
      {
        id: "demo:certificate:old.example.internal:443",
        kind: "certificate",
        subject: "old.example.internal:443",
        entity: null,
        notAfter: at(-2),
        detail: "CN=old.example.internal, issued by Example Internal CA",
      },
      {
        id: "demo:domain:example.internal",
        kind: "domain",
        subject: "example.internal",
        entity: null,
        notAfter: at(190.5),
        detail: "Registration expires; read from the registry",
      },
      {
        id: "demo:vpn-key:docker-example-01",
        kind: "vpn-key",
        subject: "docker-example-01",
        entity: null,
        notAfter: at(12.5),
        detail: "Node key of device docker-example-01",
      },
    ],
    tunnels: [
      {
        id: "demo:tunnel:docker-example-01",
        subject: "docker-example-01",
        entity: null,
        online: true,
        lastSeen: new Date(now),
      },
      {
        id: "demo:tunnel:laptop-example",
        subject: "laptop-example",
        entity: null,
        online: false,
        lastSeen: new Date(now - 45 * MIN),
      },
    ],
  });
};

/**
 * The demo's one certificate renewal entry (spec 111 R6): it covers the demo certificate that is
 * about to expire, runs on the demo's runbook VM, and a successful run moves that certificate's
 * expiry 90 days out in the fake source.
 */
export const DEMO_CERT_RENEWAL_ENTRY: CertRenewalEntry = {
  id: "wiki-demo",
  item: "demo:certificate:wiki.example.internal:443",
  host: "vm:9004",
  account: "runbook",
  renew: ["certbot", "renew", "--cert-name", "wiki.example.internal"],
  reload: ["systemctl", "reload", "nginx"],
  timeoutSec: 60,
};

export const createDemoCertRenewal = (opts: {
  expiry: FakeExpiry;
  clock?: () => Date;
}): FakeCertRenewal =>
  createFakeCertRenewal({
    entries: [DEMO_CERT_RENEWAL_ENTRY],
    expiry: opts.expiry,
    ...(opts.clock ? { clock: opts.clock } : {}),
  });
