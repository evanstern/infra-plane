// Spec 129 / ADR-0100: a device route names the device it is about, so a scoped person reads only
// the devices their grant covers; the list route passes and is cut to scope by the route itself.
import { describe, expect, it } from "vitest";
import { resourceOfPath } from "../src/auth/authorize.js";

describe("resourceOfPath for discovery", () => {
  it("names the device of a device route", () => {
    expect(resourceOfPath("/discovery/devices/02-00-00-00-00-0a", new URLSearchParams())).toBe(
      "device:02-00-00-00-00-0a",
    );
    expect(resourceOfPath("/discovery/devices/ip-192.0.2.7", new URLSearchParams())).toBe(
      "device:ip-192.0.2.7",
    );
  });

  it("names nothing for the list and the status", () => {
    expect(resourceOfPath("/discovery/devices", new URLSearchParams())).toBeNull();
    expect(resourceOfPath("/discovery/status", new URLSearchParams())).toBeNull();
  });
});
