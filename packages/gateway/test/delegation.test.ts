import type { UpstreamDelegation } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  createDelegationBroker,
  createFakeDelegation,
  type DelegationPort,
  GatewayError,
} from "../src/index.js";
import { delegationContract } from "./contract/index.js";

const clock = { now: new Date("2026-12-17T12:00:00.000Z") };
const request = {
  subject: { kind: "operator", id: "op-1", token: "operator-own-token-123" },
  actor: { kind: "agent", id: "key-1" },
  audience: "https://upstream.example.internal",
  scopes: ["read"],
  ttlSeconds: 300,
} as const;

delegationContract("fake", async () => {
  const fake = createFakeDelegation({ clock: () => clock.now });
  return {
    port: fake,
    request,
    now: () => clock.now,
    secrets: [request.subject.token],
    failures: [
      {
        name: "unavailable",
        arrange: async () => fake.failWith("delegation.unavailable", 1),
        request,
        code: "delegation.unavailable",
      },
      {
        name: "refused",
        arrange: async () => fake.failWith("delegation.refused", 1),
        request,
        code: "delegation.refused",
      },
    ],
    cleanup: async () => {},
  };
});

const d: UpstreamDelegation = { adapter: "fake", audience: "aud", scopes: ["b", "a"] };
const caller = { subject: "op-1", actor: { kind: "agent", id: "key-1" } } as const;

describe("delegation broker", () => {
  it("caches a token per subject, actor, audience and scopes until 30 s before expiry", async () => {
    let now = new Date("2026-12-17T12:00:00.000Z");
    const fake = createFakeDelegation({ clock: () => now });
    const broker = createDelegationBroker({ ports: [fake], clock: () => now });
    const first = await broker.tokenFor(d, caller);
    // scope order does not matter to the key
    const again = await broker.tokenFor({ ...d, scopes: ["a", "b"] }, caller);
    expect(again.tokenId).toBe(first.tokenId);
    expect(fake.calls).toHaveLength(1);
    // another actor, another subject: new tokens
    await broker.tokenFor(d, { ...caller, actor: { kind: "agent", id: "key-2" } });
    await broker.tokenFor(d, { ...caller, subject: "op-2" });
    expect(fake.calls).toHaveLength(3);
    // 300 s default ttl: at 269 s the token is still good, at 271 s it is renewed
    now = new Date(now.getTime() + 269_000);
    expect((await broker.tokenFor(d, caller)).tokenId).toBe(first.tokenId);
    now = new Date(now.getTime() + 2_000);
    expect((await broker.tokenFor(d, caller)).tokenId).not.toBe(first.tokenId);
  });

  it("asks the adapter for the clamped lifetime", async () => {
    const fake = createFakeDelegation();
    const broker = createDelegationBroker({ ports: [fake], clock: () => new Date() });
    await broker.tokenFor({ ...d, ttlSeconds: 3600 }, caller);
    expect(fake.calls[0]?.ttlSeconds).toBe(3600);
    expect(fake.calls[0]?.scopes).toEqual(["b", "a"]);
  });

  it("shares one in-flight exchange between concurrent calls", async () => {
    const fake = createFakeDelegation();
    const broker = createDelegationBroker({ ports: [fake], clock: () => new Date() });
    await Promise.all([broker.tokenFor(d, caller), broker.tokenFor(d, caller)]);
    expect(fake.calls).toHaveLength(1);
  });

  it("fails closed: no adapter, no subject, a failing adapter, an odd throw", async () => {
    const fake = createFakeDelegation();
    const broker = createDelegationBroker({ ports: [fake], clock: () => new Date() });
    const code = async (p: Promise<unknown>) =>
      p.then(
        () => "ok",
        (e: GatewayError) => e.code,
      );
    expect(await code(broker.tokenFor({ ...d, adapter: "keycloak" }, caller))).toBe(
      "delegation.unavailable",
    );
    expect(await code(broker.tokenFor(d, { ...caller, subject: undefined }))).toBe(
      "delegation.unavailable",
    );
    fake.failWith("delegation.refused");
    expect(await code(broker.tokenFor(d, caller))).toBe("delegation.refused");
    // a failure is not cached: once healed the next call succeeds
    fake.heal();
    expect(await code(broker.tokenFor(d, caller))).toBe("ok");
    const odd: DelegationPort = {
      adapter: "self-issued",
      exchange: async () => {
        throw new Error("connect ECONNREFUSED idp.example.internal with secret-abc");
      },
    };
    const b2 = createDelegationBroker({ ports: [odd], clock: () => new Date() });
    const err = await b2.tokenFor({ ...d, adapter: "self-issued" }, caller).catch((e) => e);
    expect(err).toBeInstanceOf(GatewayError);
    expect(err.code).toBe("delegation.unavailable");
    expect(err.message).not.toContain("secret-abc");
    expect(err.message).not.toContain("idp.example.internal");
  });

  it("the fake records calls and counts nothing but requests", async () => {
    const fake = createFakeDelegation();
    await fake.exchange(request);
    expect(fake.calls).toHaveLength(1);
    expect(JSON.stringify(fake.calls)).not.toContain("tokenId");
  });
});
