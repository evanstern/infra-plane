// Spec 115: the contract suites over the adapters that live in core.
import { createEnvRootSecret } from "../src/app/credentials/env-root.js";
import { createFakeBroker } from "../src/app/credentials/fake-broker.js";
import { createStaticBroker } from "../src/app/credentials/static-broker.js";
import { credentialBrokerContract } from "./contract/credential-broker.contract.js";
import { rootSecretContract } from "./contract/root-secret.contract.js";

const request = {
  target: { kind: "proxmox", paths: ["/vms/101"] },
  purpose: "vm.start on VM 101",
  planId: null,
  ttlSeconds: 300,
} as const;

credentialBrokerContract("static", async () => ({
  broker: createStaticBroker({ kind: "proxmox", read: () => "user@pve!tok=configured-secret" }),
  request,
  mints: false,
  unreachable: () =>
    createStaticBroker({
      kind: "proxmox",
      read: () => {
        throw new Error("unset");
      },
    }),
  cleanup: async () => undefined,
}));

credentialBrokerContract("fake", async () => {
  const broker = createFakeBroker({ kind: "proxmox" });
  return {
    broker,
    request,
    mints: true,
    unreachable: () => {
      const down = createFakeBroker({ kind: "proxmox" });
      down.failIssue = true;
      return down;
    },
    cleanup: async () => undefined,
  };
});

rootSecretContract("env", async () => {
  const value = `user@pve!tok=${Math.random().toString(36).slice(2)}`;
  return {
    source: createEnvRootSecret({ sources: { PVE_ROOT: () => value } }),
    known: { ref: { kind: "proxmox", name: "PVE_ROOT" }, value },
    missing: { kind: "proxmox", name: "NOT_THERE" },
    unreachable: () =>
      createEnvRootSecret({
        sources: {
          PVE_ROOT: () => {
            throw new Error(`boom ${value}`);
          },
        },
      }),
    cleanup: async () => undefined,
  };
});
