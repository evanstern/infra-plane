import { describe, expect, it } from "vitest";
import { buildSubjects, parseSubjectKey, type SubjectsConfig } from "../src/domain/backups.js";

const config: SubjectsConfig = {
  defaults: { intervalHours: 24, graceRatio: 0.5 },
  services: [
    { name: "db", intervalHours: 6 },
    { name: "cache", notBackedUp: "rebuilt from source" },
    { name: "web" },
  ],
};

const vms = [
  { vmid: 101, name: "web" },
  { vmid: 102, name: "db" },
];

const build = (over: Partial<Parameters<typeof buildSubjects>[0]> = {}) =>
  buildSubjects({ vms, inventoryKnown: true, config, backups: [], ...over });

describe("buildSubjects", () => {
  it("makes a subject of every inventory VM and every declared service", () => {
    const s = build();
    expect(s.map((x) => x.key)).toEqual([
      "vm:101",
      "vm:102",
      "service:db",
      "service:cache",
      "service:web",
    ]);
    expect(s.find((x) => x.key === "vm:101")).toMatchObject({
      kind: "vm",
      name: "web",
      origin: "inventory",
      intervalHours: 24,
      graceRatio: 0.5,
      notBackedUp: null,
    });
  });

  it("uses a service's own interval, else the defaults", () => {
    const s = build();
    expect(s.find((x) => x.key === "service:db")).toMatchObject({
      origin: "declared",
      intervalHours: 6,
      graceRatio: 0.5,
    });
    expect(s.find((x) => x.key === "service:web")?.intervalHours).toBe(24);
  });

  it("carries the notBackedUp reason", () => {
    expect(build().find((x) => x.key === "service:cache")?.notBackedUp).toBe("rebuilt from source");
  });

  it("keeps a VM and a service with the same name apart", () => {
    const s = build();
    const keys = s.filter((x) => x.name === "web").map((x) => x.key);
    expect(keys.sort()).toEqual(["service:web", "vm:101"]);
  });

  it("lists an undeclared archive folder as undeclared", () => {
    const s = build({ backups: [{ subject: "service:old-thing" }] });
    expect(s.find((x) => x.key === "service:old-thing")).toMatchObject({
      kind: "service",
      name: "old-thing",
      origin: "undeclared",
      notBackedUp: null,
    });
  });

  it("lists a backup of a VM not in the inventory as orphaned", () => {
    const s = build({ backups: [{ subject: "vm:9999" }] });
    expect(s.find((x) => x.key === "vm:9999")).toMatchObject({ kind: "vm", origin: "orphaned" });
  });

  it("lists a subject once however many backups it has", () => {
    const s = build({
      backups: [{ subject: "vm:9999" }, { subject: "vm:9999" }, { subject: "vm:101" }],
    });
    expect(s.filter((x) => x.key === "vm:9999")).toHaveLength(1);
    expect(s.filter((x) => x.key === "vm:101")).toHaveLength(1);
  });

  it("does not call a VM backup orphaned while the inventory is unknown", () => {
    const s = build({ vms: [], inventoryKnown: false, backups: [{ subject: "vm:101" }] });
    expect(s.find((x) => x.key === "vm:101")).toBeUndefined();
    expect(s.some((x) => x.origin === "orphaned")).toBe(false);
  });
});

describe("parseSubjectKey", () => {
  it("accepts vm and service keys and refuses others", () => {
    expect(parseSubjectKey("vm:101")).toBe("vm:101");
    expect(parseSubjectKey("service:db")).toBe("service:db");
    expect(parseSubjectKey("vm:0")).toBeNull();
    expect(parseSubjectKey("vm:abc")).toBeNull();
    expect(parseSubjectKey("db")).toBeNull();
    expect(parseSubjectKey("service:")).toBeNull();
  });
});
