// Spec 129 SC1: guest NICs from the VM config and the guest agent fixture.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProxmoxHypervisor } from "../src/index.js";
import {
  FIXTURE_TOKEN_ID,
  FIXTURE_TOKEN_SECRET,
  type PveFixture,
  startPveFixture,
} from "./fixtures/pve-fixture-server.js";

let fixture: PveFixture;
let hv: ReturnType<typeof createProxmoxHypervisor>;
beforeAll(async () => {
  fixture = await startPveFixture();
  hv = createProxmoxHypervisor({
    baseUrl: fixture.baseUrl,
    tokenId: FIXTURE_TOKEN_ID,
    tokenSecret: FIXTURE_TOKEN_SECRET,
  });
});
afterAll(() => fixture.close());

describe("proxmox guest NICs", () => {
  it("reports the guestNics capability", () => {
    expect(hv.capabilities().guestNics).toBe(true);
  });

  it("reads MACs from netN config lines and addresses from the guest agent", async () => {
    const nics = (await hv.guestNics?.()) ?? [];
    const of = (vmid: number) => nics.filter((n) => n.vmid === vmid);
    // The running guest with an agent: both NICs, only the first has addresses; loopback and link-local are dropped.
    expect(of(103).map((n) => [n.mac, [...n.ips]])).toEqual([
      ["02:00:00:00:10:03", ["192.0.2.13"]],
      ["02:00:00:00:10:13", []],
    ]);
    // A stopped guest has its MAC and no address.
    expect(of(102).map((n) => [n.mac, [...n.ips]])).toEqual([["02:00:00:00:10:02", []]]);
  });

  it("leaves out templates, containers and guests with no NIC", async () => {
    const ids = new Set(((await hv.guestNics?.()) ?? []).map((n) => n.vmid));
    expect(ids.has(107)).toBe(false);
    expect(ids.has(108)).toBe(false);
    expect(ids.has(104)).toBe(false);
  });
});
