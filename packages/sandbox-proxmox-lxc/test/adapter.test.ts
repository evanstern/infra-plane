import { isPortError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createProxmoxLxcSandbox } from "../src/index.js";
import {
  createFakeHost,
  createFakeLxcPve,
  type FxCt,
  NODE,
  TEMPLATE,
} from "./fixtures/fake-lxc.js";

const spec = {
  image: "check-tools",
  cpu: 2,
  memoryMb: 768,
  diskMb: 3072,
  network: "none" as const,
  idleSec: 600,
  labels: {},
};

const build = (extra: { bridge?: string; seed?: FxCt[] } = {}) => {
  const pve = createFakeLxcPve(extra.seed);
  pve.programs = { echo: (a) => ({ exitCode: 0, stdout: a.join("|") }) };
  const host = createFakeHost(pve);
  const port = createProxmoxLxcSandbox({
    client: pve,
    node: NODE,
    template: TEMPLATE,
    range: { from: 9000, to: 9009 },
    ...(extra.bridge ? { bridge: extra.bridge } : {}),
    host,
    pollMs: 1,
    sleep: async () => {},
  });
  return { pve, host, port };
};

const ordinary = (vmid: number): FxCt => ({
  vmid,
  status: "running",
  config: { tags: "prod", net0: "name=eth0,bridge=vmbr0" },
  files: new Map(),
  programs: {},
});

describe("proxmox-lxc sandbox adapter", () => {
  it("clones the template, drops every net device, sets limits and the tag, then starts", async () => {
    const { pve, port } = build();
    const sb = await port.open(spec);
    expect(sb.id).toBe("9000");
    const ct = pve.cts.get(9000);
    expect(ct?.config.tags).toContain("infra-plane-sandbox");
    expect(ct?.config.cores).toBe("2");
    expect(ct?.config.memory).toBe("768");
    expect(Object.keys(ct?.config ?? {}).some((k) => /^net\d+$/.test(k))).toBe(false);
    expect(ct?.config.rootfs).toContain("size=3072M");
    expect(ct?.status).toBe("running");
    const seq = pve.calls.filter((c) => c.method !== "GET").map((c) => `${c.method} ${c.path}`);
    expect(seq[0]).toBe(`POST /nodes/${NODE}/lxc/${TEMPLATE}/clone`);
    expect(seq.at(-1)).toBe(`POST /nodes/${NODE}/lxc/9000/status/start`);
    expect(pve.calls.some((c) => c.path.includes("firewall"))).toBe(false);
  });

  it("gives an allow-list a bridge and a default-drop firewall, only when a bridge is set", async () => {
    const withNet = { ...spec, network: { allow: ["192.0.2.10"] } };
    await expect(build().port.open(withNet)).rejects.toSatisfy((e) => isPortError(e, "Invalid"));
    const { pve, port } = build({ bridge: "vmbr9" });
    expect(port.capabilities().network).toBe("allow-list");
    await port.open(withNet);
    expect(pve.cts.get(9000)?.config.net0).toContain("bridge=vmbr9");
    const fw = pve.calls.filter((c) => c.path.includes("firewall"));
    expect(fw[0]?.params).toMatchObject({ enable: 1, policy_out: "DROP" });
    expect(fw[1]?.params).toMatchObject({ type: "out", action: "ACCEPT", dest: "192.0.2.10" });
  });

  it("refuses an allow-list entry that is not a plain target", async () => {
    const { port } = build({ bridge: "vmbr9" });
    await expect(port.open({ ...spec, network: { allow: ["a b; rm -rf /"] } })).rejects.toSatisfy(
      (e) => isPortError(e, "Invalid"),
    );
  });

  it("destroys a container whose start fails", async () => {
    const { pve, port } = build();
    pve.startExit = "start failed";
    await expect(port.open(spec)).rejects.toSatisfy((e) => isPortError(e, "Invalid"));
    expect(pve.cts.has(9000)).toBe(false);
  });

  it("skips ids held by other containers and refuses when the range is full", async () => {
    const seed = Array.from({ length: 10 }, (_, i) => ordinary(9000 + i));
    const { port } = build({ seed });
    await expect(port.open(spec)).rejects.toSatisfy((e) => isPortError(e, "Conflict"));
    const one = build({ seed: [ordinary(9000)] });
    expect((await one.port.open(spec)).id).toBe("9001");
  });

  it("never touches an id outside the range or a container without the tag", async () => {
    const { pve, port } = build({ seed: [ordinary(9005), ordinary(100)] });
    for (const id of ["100", "9010", "abc"]) {
      await expect(port.close({ id, kind: "proxmox-lxc" })).rejects.toSatisfy((e) =>
        isPortError(e, "Forbidden"),
      );
    }
    await expect(port.close({ id: "9005", kind: "proxmox-lxc" })).rejects.toSatisfy((e) =>
      isPortError(e, "Forbidden"),
    );
    expect(pve.cts.has(9005)).toBe(true);
    expect(pve.calls.some((c) => c.method === "DELETE")).toBe(false);
    expect(await port.listLeftovers()).toEqual([]);
  });

  it("passes argv, cwd and env as a list, never one string", async () => {
    const { host, port } = build();
    const sb = await port.open(spec);
    const hostile = "a b; $(touch /tmp/x) 'q'";
    const r = await port.exec(sb, ["echo", hostile], {
      cwd: "/work",
      env: { LANG: "C" },
      timeoutSec: 20,
    });
    expect(r.stdout).toBe(hostile);
    const run = host.runs.at(-1);
    expect(run?.argv.slice(0, 5)).toEqual(["pct", "exec", "9000", "--", "/bin/sh"]);
    expect(run?.argv).toContain(hostile);
    expect(run?.argv).toEqual(expect.arrayContaining(["timeout", "20", "env", "LANG=C", "/work"]));
    expect(run?.argv.every((a) => typeof a === "string")).toBe(true);
  });

  it("refuses a relative or climbing path and a bad env name", async () => {
    const { port } = build();
    const sb = await port.open(spec);
    await expect(port.putFile(sb, "work/x", new Uint8Array())).rejects.toSatisfy((e) =>
      isPortError(e, "Invalid"),
    );
    await expect(port.getFile(sb, "/work/../etc/shadow")).rejects.toSatisfy((e) =>
      isPortError(e, "Invalid"),
    );
    await expect(port.exec(sb, ["echo"], { env: { "A B": "1" }, timeoutSec: 5 })).rejects.toSatisfy(
      (e) => isPortError(e, "Invalid"),
    );
  });

  it("cleans its staging file on the node after a push", async () => {
    const { host, port } = build();
    const sb = await port.open(spec);
    await port.putFile(sb, "/work/a.txt", new TextEncoder().encode("hi"));
    expect(host.files.size).toBe(0);
  });

  it("lists only tagged containers of its range", async () => {
    const { port } = build({ seed: [ordinary(9003)] });
    await port.open(spec);
    expect((await port.listLeftovers()).map((r) => r.id)).toEqual(["9000"]);
  });

  it("refuses a template inside the range and limits above its caps", async () => {
    const pve = createFakeLxcPve();
    expect(() =>
      createProxmoxLxcSandbox({
        client: pve,
        node: NODE,
        template: 9003,
        range: { from: 9000, to: 9009 },
        host: createFakeHost(pve),
      }),
    ).toThrow();
    await expect(build().port.open({ ...spec, cpu: 99 })).rejects.toSatisfy((e) =>
      isPortError(e, "Invalid"),
    );
  });
});
