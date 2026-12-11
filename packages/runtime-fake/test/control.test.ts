import { afterEach, describe, expect, it } from "vitest";
import { createFakeRuntime, type FakeControl, startRuntimeControl } from "../src/index.js";

let control: FakeControl | undefined;
afterEach(async () => {
  await control?.close();
  control = undefined;
});

const rt = () =>
  createFakeRuntime({
    name: "docker-example-01",
    kind: "fake",
    stacks: [{ name: "web", workloads: [{ id: "a", name: "a", image: { ref: "x:1" } }] }],
  });

const post = (c: FakeControl, path: string, method = "POST", body?: object) =>
  fetch(`http://127.0.0.1:${c.port}${path}`, {
    method,
    ...(body
      ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } }
      : {}),
  });

describe("runtime control endpoint", () => {
  it("stops, starts, emits, changes the image and toggles unreachable", async () => {
    const fake = rt();
    control = await startRuntimeControl([fake], 0);
    expect((await post(control, "/runtime/docker-example-01/workloads/a/stop")).status).toBe(204);
    expect((await fake.getWorkload("a"))?.state).toBe("exited");
    expect((await post(control, "/runtime/docker-example-01/workloads/a/start")).status).toBe(204);
    expect((await fake.getWorkload("a"))?.state).toBe("running");
    expect(
      (
        await post(control, "/runtime/docker-example-01/workloads/a/emit", "POST", {
          text: "hello",
        })
      ).status,
    ).toBe(204);
    expect((await fake.logs("a", { tail: 1 }))[0]?.text).toBe("hello");
    expect(
      (await post(control, "/runtime/docker-example-01/workloads/a/image", "POST", { ref: "x:2" }))
        .status,
    ).toBe(204);
    expect((await fake.getWorkload("a"))?.image?.ref).toBe("x:2");
    expect((await post(control, "/runtime/docker-example-01/unreachable")).status).toBe(204);
    expect(await fake.ping()).toBe(false);
    expect((await post(control, "/runtime/docker-example-01/unreachable", "DELETE")).status).toBe(
      204,
    );
    expect(await fake.ping()).toBe(true);
    expect(
      (await post(control, "/runtime/docker-example-01/capabilities/networks", "DELETE")).status,
    ).toBe(204);
    expect(fake.capabilities().networks).toBe(false);
  });

  it("answers 404 for an unknown host or workload", async () => {
    control = await startRuntimeControl([rt()], 0);
    expect((await post(control, "/runtime/nope/workloads/a/stop")).status).toBe(404);
    expect((await post(control, "/runtime/docker-example-01/workloads/zzz/stop")).status).toBe(404);
  });
});
