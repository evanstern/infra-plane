// Spec 129 SC1: nmap XML fixtures parsed, the allow list and the maximum size refuse, no real nmap.
import { readFileSync } from "node:fs";
import { PortError } from "@infra-plane/core";
import { discoveryContract } from "@infra-plane/core/test/contract";
import { describe, expect, it } from "vitest";
import { createNmapDiscovery, type NmapRunner, parseNmapXml } from "../src/index.js";

const fixture = (name: string): string =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

const calls: string[][] = [];
const runner: NmapRunner = async (_bin, args) => {
  calls.push([...args]);
  return { stdout: args.includes("-sn") ? fixture("ping.xml") : fixture("tcp.xml"), code: 0 };
};
const later = () => new Date(Date.now() + 5000);
const build = (over: Record<string, unknown> = {}) =>
  createNmapDiscovery({ instance: "lan-scan", allow: ["198.51.100.0/24"], runner, ...over });

discoveryContract("nmap", async () => ({
  port: build(),
  scan: { subnet: "198.51.100.0/24", probes: ["ping", "tcp-top"] },
  refusedSubnet: "203.0.113.0/24",
  cleanup: async () => undefined,
}));

describe("nmap XML", () => {
  it("reads hosts that are up, with MAC, vendor, hostname and open ports", () => {
    const ping = parseNmapXml(fixture("ping.xml"), "lan-scan", new Date(0));
    expect(ping.map((s) => s.ip)).toEqual(["198.51.100.21", "198.51.100.30"]);
    expect(ping[0]).toMatchObject({
      mac: "02:00:00:00:a0:01",
      vendor: "Example Printers",
      hostname: "label-printer-example.example.internal",
    });
    expect(ping[0]?.ports).toBeUndefined();
    const tcp = parseNmapXml(fixture("tcp.xml"), "lan-scan", new Date(0));
    expect(tcp[0]?.ports).toEqual([22, 443]);
    expect(tcp[1]?.ports).toEqual([8080]);
  });
});

describe("nmap adapter", () => {
  it("runs ping then tcp and merges by address", async () => {
    calls.length = 0;
    const found = await build().scan("198.51.100.0/24", ["ping", "tcp-top"], later());
    expect(calls).toHaveLength(2);
    expect(calls[0]).toEqual(["-sn", "-oX", "-", "198.51.100.0/24"]);
    expect(calls[1]).toEqual([
      "-sT",
      "--open",
      "-p",
      "22,80,443,8080",
      "-oX",
      "-",
      "198.51.100.0/24",
    ]);
    const printer = found.find((s) => s.ip === "198.51.100.21");
    expect(printer?.ports).toEqual([22, 443]);
    expect(printer?.hostname).toContain("label-printer");
    expect(found.map((s) => s.ip).sort()).toEqual([
      "198.51.100.21",
      "198.51.100.30",
      "198.51.100.40",
    ]);
  });

  it("refuses a subnet off the allow list and one over the size limit before running anything", async () => {
    calls.length = 0;
    const big = build({ allow: ["198.51.0.0/16"] });
    const refuse = async (p: Promise<unknown>) =>
      expect(
        await p.then(
          () => null,
          (e: unknown) => e,
        ),
      ).toMatchObject({ code: "Forbidden" });
    await refuse(build().scan("203.0.113.0/24", ["ping"], later()));
    await refuse(big.scan("198.51.0.0/16", ["ping"], later()));
    await refuse(big.scan("198.51.0.0/21", ["ping"], later()));
    expect(calls).toHaveLength(0);
    await expect(big.scan("198.51.100.0/22", ["ping"], later())).resolves.toBeDefined();
  });

  it("accepts a larger subnet only when the maximum is raised", async () => {
    const raised = build({ allow: ["198.51.0.0/16"], maxPrefix: 16 });
    await expect(raised.scan("198.51.0.0/16", ["ping"], later())).resolves.toBeDefined();
  });

  it("says Unreachable, with no output in the message, when nmap cannot start or fails", async () => {
    const down = build({
      runner: async () => {
        throw new Error("spawn secret-path ENOENT");
      },
    });
    const err = await down.scan("198.51.100.0/24", ["ping"], later()).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(PortError);
    expect((err as PortError).code).toBe("Unreachable");
    expect((err as PortError).message).not.toContain("secret-path");
    const failed = build({ runner: async () => ({ stdout: "boom", code: 1 }) });
    await expect(failed.scan("198.51.100.0/24", ["ping"], later())).rejects.toMatchObject({
      code: "Unreachable",
    });
  });
});
