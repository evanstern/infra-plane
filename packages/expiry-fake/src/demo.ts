// Demo data for the fake expiry source (spec 065 quickstart): one certificate in each state, a
// domain, a VPN node key and two tunnels, one of them not seen for 45 minutes. Names are
// placeholders (ADR-0002). Dates are relative to the clock at start-up; the control port moves them.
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
