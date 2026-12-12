import { secretSourceContract } from "@infra-plane/core/test/contract";
import { createVaultwardenSecretSource } from "../src/index.js";
import {
  FIXTURE_SECRET_STRINGS,
  FIXTURE_TOKEN,
  startBwFixture,
} from "./fixtures/bw-serve-fixture.js";
import { closedPort } from "./ports.js";

secretSourceContract("secrets-vaultwarden over a bw serve fixture", async () => {
  const fx = await startBwFixture({ token: FIXTURE_TOKEN });
  const make = (url: string, token?: string) =>
    createVaultwardenSecretSource({ id: "vault-example", url, ...(token ? { token } : {}) });
  const dead = await closedPort();
  return {
    source: make(fx.url, FIXTURE_TOKEN),
    fixtures: { secret: { name: "db-password", folder: "shop" } },
    neverContains: FIXTURE_SECRET_STRINGS,
    unreachable: () => make(`http://127.0.0.1:${dead}`),
    forbidden: () => make(fx.url, "wrong-token"),
    cleanup: () => fx.close(),
  };
});
