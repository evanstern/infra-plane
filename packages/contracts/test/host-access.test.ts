// Spec 064 T001: the host-access wire schemas: key names look like environment variables, the key
// kind is an enum that holds only "env", and known-hosts lines are checked loosely enough for every
// OpenSSH key type but refuse markers, multi-line text and junk.
import { describe, expect, it } from "vitest";
import {
  HOST_KEY_REF_KINDS,
  hostAccessFieldsSchema,
  hostAccessPutRequestSchema,
  hostAccessViewSchema,
  hostKeyRefSchema,
  knownHostsLineSchema,
} from "../src/index.js";

const BODY = "A".repeat(43);

describe("key references", () => {
  it("names look like environment variables, and only env exists today", () => {
    expect([...HOST_KEY_REF_KINDS]).toEqual(["env"]);
    expect(hostKeyRefSchema.safeParse({ kind: "env", name: "IP_KEY_HYGIENE" }).success).toBe(true);
    expect(hostKeyRefSchema.safeParse({ kind: "env", name: "_X1" }).success).toBe(true);
    for (const name of ["ip_key", "1KEY", "KEY-NAME", "KEY NAME", "", "KEY$", "/etc/key"]) {
      expect(hostKeyRefSchema.safeParse({ kind: "env", name }).success).toBe(false);
    }
    expect(hostKeyRefSchema.safeParse({ kind: "vault", name: "IP_KEY" }).success).toBe(false);
  });

  it("has no field that could hold a key value", () => {
    expect(
      hostKeyRefSchema.safeParse({ kind: "env", name: "IP_KEY", value: "secret" }).success,
    ).toBe(false);
    expect(
      hostAccessFieldsSchema.safeParse({
        hygiene: { user: "u", keyRef: { kind: "env", name: "IP_KEY" }, privateKey: "x" },
      }).success,
    ).toBe(false);
  });
});

describe("known-hosts lines", () => {
  it.each([
    `host.example.internal ssh-ed25519 ${BODY}`,
    `host.example.internal,192.0.2.7 ssh-rsa ${"B".repeat(60)}==`,
    `[host.example.internal]:2222 ecdsa-sha2-nistp256 ${BODY} a comment`,
    `|1|c2FsdA==|aGFzaA== sk-ssh-ed25519@openssh.com ${BODY}`,
    `host.example.internal future-key-type-9 ${BODY}`,
  ])("accepts %s", (line) => {
    expect(knownHostsLineSchema.safeParse(line).success).toBe(true);
  });

  it.each([
    "",
    "host.example.internal",
    "host.example.internal ssh-ed25519",
    "host.example.internal ssh-ed25519 !!!notbase64!!!!!!!!",
    `@cert-authority host.example.internal ssh-ed25519 ${BODY}`,
    `# host.example.internal ssh-ed25519 ${BODY}`,
    `host.example.internal ssh-ed25519 ${BODY}\nother.example.internal ssh-ed25519 ${BODY}`,
    `host.example.internal ssh-ed25519 ${BODY} \u0007`,
    `host.example.internal ssh-ed25519 ${"A".repeat(3000)}`,
  ])("refuses %j", (line) => {
    expect(knownHostsLineSchema.safeParse(line).success).toBe(false);
  });
});

describe("requests and views", () => {
  it("a put needs expectedVersion, and every field is optional", () => {
    expect(hostAccessPutRequestSchema.safeParse({}).success).toBe(false);
    expect(hostAccessPutRequestSchema.safeParse({ expectedVersion: null }).success).toBe(true);
    expect(hostAccessPutRequestSchema.safeParse({ expectedVersion: 0 }).success).toBe(false);
    expect(hostAccessPutRequestSchema.safeParse({ expectedVersion: 2, port: 70000 }).success).toBe(
      false,
    );
    expect(hostAccessPutRequestSchema.safeParse({ expectedVersion: 2, extra: true }).success).toBe(
      false,
    );
  });

  it("the drill account is a user and a key reference, like the patch account", () => {
    const ok = hostAccessPutRequestSchema.safeParse({
      expectedVersion: null,
      drill: { user: "ip-drill", keyRef: { kind: "env", name: "IP_KEY_DRILL" } },
    });
    expect(ok.success).toBe(true);
    expect(
      hostAccessPutRequestSchema.safeParse({
        expectedVersion: null,
        drill: { user: "ip-drill", keyRef: { kind: "env", name: "IP_KEY_DRILL" }, extra: 1 },
      }).success,
    ).toBe(false);
  });

  it("the runbook account is a user and a key reference, and nothing else (spec 119 D4)", () => {
    const ok = hostAccessPutRequestSchema.safeParse({
      expectedVersion: null,
      runbook: { user: "ip-runbook", keyRef: { kind: "env", name: "IP_KEY_RUNBOOK" } },
    });
    expect(ok.success).toBe(true);
    for (const bad of [
      { user: "ip-runbook", keyRef: { kind: "env", name: "IP_KEY_RUNBOOK" }, extra: 1 },
      { user: "ip-runbook", keyRef: { kind: "env", name: "lower" } },
      { user: "bad user", keyRef: { kind: "env", name: "IP_KEY_RUNBOOK" } },
    ]) {
      expect(
        hostAccessPutRequestSchema.safeParse({ expectedVersion: null, runbook: bad }).success,
      ).toBe(false);
    }
  });

  it("a view's status is one of the four words", () => {
    const base = {
      entity: "vm:9001",
      origin: "file",
      version: null,
      address: "a.example.internal",
      port: 22,
      hygiene: { user: "u", keyRef: { kind: "env", name: "k" }, sudo: false },
      patch: null,
      drill: null,
      runbook: null,
      knownHosts: [],
      knownHostsPath: null,
      enabled: true,
      sources: {
        address: "file",
        port: null,
        hygieneUser: "file",
        hygieneKey: "file",
        hygieneSudo: null,
        patchUser: null,
        patchKey: null,
        drillUser: null,
        drillKey: null,
        runbookUser: null,
        runbookKey: null,
        knownHosts: null,
        enabled: "file",
      },
      overrides: {},
    };
    for (const status of ["ok", "disabled", "host-key-unknown", "key-not-available:IP_KEY"]) {
      expect(hostAccessViewSchema.safeParse({ ...base, status }).success).toBe(true);
    }
    expect(hostAccessViewSchema.safeParse({ ...base, status: "broken" }).success).toBe(false);
  });
});
