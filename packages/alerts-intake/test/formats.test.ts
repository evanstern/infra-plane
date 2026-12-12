import { PortError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createAlertmanagerFormat, createGenericFormat, createIntakeFormat } from "../src/index.js";
import { fixture } from "./fixtures.js";

describe("generic format", () => {
  const f = createGenericFormat();
  it("maps every field and applies the default severity", () => {
    const [a, b] = f.parse(fixture("generic-firing.json"));
    expect(a).toEqual({
      fingerprint: "disk-full",
      name: "Disk almost full",
      status: "firing",
      severity: "critical",
      summary: "92% used",
      labels: { mount: "/" },
      startedAt: new Date("2026-12-11T10:00:00Z"),
      entityHint: "vm:101",
    });
    expect(b?.severity).toBe("warning");
    expect(b?.summary).toBeNull();
    expect(b?.startedAt).toBeNull();
    expect(b?.entityHint).toBeNull();
  });

  it("hashes name and sorted labels when the id is absent, regardless of label order", () => {
    const one = f.parse({
      alerts: [{ name: "x", status: "firing", labels: { a: "1", b: "2" } }],
    })[0];
    const two = f.parse({
      alerts: [{ name: "x", status: "resolved", labels: { b: "2", a: "1" } }],
    })[0];
    const other = f.parse({ alerts: [{ name: "x", status: "firing", labels: { a: "1" } }] })[0];
    expect(one?.fingerprint).toBe(two?.fingerprint);
    expect(one?.fingerprint).not.toBe(other?.fingerprint);
    expect(one?.fingerprint).toMatch(/^[0-9a-f]{16}$/);
  });

  it("names the failing field", () => {
    try {
      f.parse({ alerts: [{ name: "x", status: "weird" }] });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(PortError);
      expect((e as PortError).message).toContain("alerts.0.status");
    }
  });

  it("does not echo a rejected value", () => {
    try {
      f.parse({ alerts: [{ name: "x", status: "s3cr3t-looking-value" }] });
      expect.unreachable();
    } catch (e) {
      expect((e as PortError).message).not.toContain("s3cr3t-looking-value");
    }
  });
});

describe("alertmanager format", () => {
  const f = createAlertmanagerFormat();
  it("maps labels, annotations, fingerprint and times", () => {
    const [a, b] = f.parse(fixture("alertmanager-firing.json"));
    expect(a).toEqual({
      fingerprint: "3a1b2c4d5e6f7081",
      name: "HighLoad",
      status: "firing",
      severity: "critical",
      summary: "Load above 8 for 10 minutes",
      labels: {
        alertname: "HighLoad",
        severity: "critical",
        instance: "node-a.example.internal:9100",
        entity: "node:node-a",
      },
      startedAt: new Date("2026-12-11T10:00:00.000Z"),
      entityHint: "node:node-a",
    });
    // No fingerprint: a hash of the sorted labels; unknown severity word falls back to warning.
    expect(b?.fingerprint).toMatch(/^[0-9a-f]{16}$/);
    expect(b?.severity).toBe("warning");
    expect(b?.summary).toBeNull();
    expect(b?.entityHint).toBeNull();
  });

  it("falls back to the description, and ignores the zero start time", () => {
    const [a] = f.parse({
      version: "4",
      alerts: [
        {
          status: "firing",
          labels: { alertname: "X" },
          annotations: { description: "described" },
          startsAt: "0001-01-01T00:00:00Z",
        },
      ],
    });
    expect(a?.summary).toBe("described");
    expect(a?.startedAt).toBeNull();
  });

  it("accepts a body without a version field", () => {
    expect(f.parse({ alerts: [{ status: "firing", labels: { alertname: "X" } }] }).length).toBe(1);
  });
});

describe("createIntakeFormat", () => {
  it("builds each format by kind and refuses an unknown one", () => {
    expect(createIntakeFormat("generic").kind).toBe("generic");
    expect(createIntakeFormat("alertmanager").kind).toBe("alertmanager");
    expect(() => createIntakeFormat("xml")).toThrow(PortError);
  });
});
