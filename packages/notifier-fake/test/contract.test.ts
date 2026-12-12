import { notifierContract } from "@infra-plane/core/test/contract";
import { createFakeNotifier } from "../src/index.js";

notifierContract("notifier-fake", async () => ({
  notifier: createFakeNotifier({ name: "phone-example" }),
  unreachable: () => {
    const n = createFakeNotifier({ name: "phone-example" });
    n.failWith("Unreachable");
    return n;
  },
  forbidden: () => {
    const n = createFakeNotifier({ name: "phone-example" });
    n.failWith("Forbidden");
    return n;
  },
  invalid: () => {
    const n = createFakeNotifier({ name: "phone-example" });
    n.failWith("Invalid");
    return n;
  },
  async cleanup() {},
}));

notifierContract("notifier-fake with actions and no priority", async () => ({
  notifier: createFakeNotifier({
    name: "buttons-example",
    capabilities: { actions: true, priority: false, markdown: false },
  }),
  async cleanup() {},
}));
