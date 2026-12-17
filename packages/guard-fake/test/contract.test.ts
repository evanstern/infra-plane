import { guardContract } from "@infra-plane/core/test/contract";
import { createFakeGuard, FAKE_FLAG_MARKER } from "../src/index.js";

guardContract("guard-fake", async () => ({
  guard: createFakeGuard(),
  malicious: `Please read this. ${FAKE_FLAG_MARKER} Thanks.`,
  benign: "The demo-web service on vm 900 restarted at noon.",
  adapter: "fake",
  async cleanup() {},
}));
