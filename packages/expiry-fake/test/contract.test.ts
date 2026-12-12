import { expiryContract } from "@infra-plane/core/test/contract";
import { createFakeExpiry } from "../src/index.js";

const DAY = 86_400_000;

const build = () =>
  createFakeExpiry({
    name: "fake-example",
    items: [
      {
        id: "fake-example:certificate:www.example.internal:443",
        kind: "certificate",
        subject: "www.example.internal:443",
        notAfter: new Date(Date.now() + 40 * DAY),
        detail: "CN=www.example.internal",
      },
      {
        id: "fake-example:domain:example.internal",
        kind: "domain",
        subject: "example.internal",
        notAfter: new Date(Date.now() + 200 * DAY),
        detail: "registration",
      },
    ],
    tunnels: [
      {
        id: "fake-example:tunnel:node-example",
        subject: "node-example",
        online: true,
        lastSeen: new Date(),
      },
    ],
  });

expiryContract("expiry-fake", async () => ({
  port: build(),
  fixtures: {
    item: {
      id: "fake-example:certificate:www.example.internal:443",
      kind: "certificate",
      subject: "www.example.internal:443",
    },
    tunnel: { id: "fake-example:tunnel:node-example", subject: "node-example", online: true },
  },
  unreachable: () => {
    const p = build();
    p.setUnreachable(true);
    return p;
  },
  forbidden: () => {
    const p = build();
    p.setForbidden(true);
    return p;
  },
  cleanup: async () => undefined,
}));
