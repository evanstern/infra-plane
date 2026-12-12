import { describe, expect, it } from "vitest";
import { hypervisorLabel } from "../src/hypervisor-label.js";

describe("hypervisorLabel", () => {
  it("names Proxmox for the proxmox adapter", () => {
    expect(
      hypervisorLabel({
        hypervisor: {
          kind: "proxmox",
          url: "https://pve.example.internal",
          tokenId: "t",
          tokenSecret: "s",
          caFile: undefined,
          insecureTls: false,
        },
      }),
    ).toBe("Proxmox");
  });
  it("names the demo hypervisor for the fake adapter", () => {
    expect(hypervisorLabel({ hypervisor: { kind: "fake" } })).toBe("Demo hypervisor");
  });
});
