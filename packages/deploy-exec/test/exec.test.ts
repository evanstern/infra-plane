import { PortError, type RunnerEvent } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import {
  createAnsibleRunner,
  createComposeRunner,
  createScriptRunner,
  runArgv,
} from "../src/index.js";
import { envOf, future, request, SECRET, TOOL, TRANSPORT } from "./support.js";

const collect = async (
  r: ReturnType<typeof createScriptRunner>,
  req = request,
  deadline = future(),
) => {
  const events: RunnerEvent[] = [];
  const result = await r.deploy(req, (e) => void events.push(e), deadline);
  return { events, result };
};

const base = (mode = "ok") => ({ env: ["FAKE_MODE", "FAKE_TOKEN"], envSource: envOf(mode) });

describe("runArgv", () => {
  it("passes arguments as they are, with no shell", async () => {
    const lines: string[] = [];
    const r = await runArgv({
      argv: [TOOL, "a b", "$(echo hacked)", "x;echo hacked", "*"],
      env: { PATH: process.env.PATH ?? "" },
      deadline: future(),
      onLine: (l) => void lines.push(l),
    });
    expect(r.exitCode).toBe(0);
    expect(lines).toContain("ARG[a b]");
    expect(lines).toContain("ARG[$(echo hacked)]");
    expect(lines).toContain("ARG[x;echo hacked]");
    expect(lines).toContain("ARG[*]");
    expect(lines).not.toContain("hacked");
  });

  it("gives the child only the env it was handed", async () => {
    const lines: string[] = [];
    await runArgv({
      argv: ["/bin/sh", "-c", 'echo "[${NOT_ALLOWED:-none}] [${HOME:-nohome}]"'],
      env: { PATH: process.env.PATH ?? "" },
      deadline: future(),
      onLine: (l) => void lines.push(l),
    });
    expect(lines).toEqual(["[none] [nohome]"]);
  });

  it("kills the process group at the deadline", async () => {
    const t0 = Date.now();
    const r = await runArgv({
      argv: [TOOL],
      env: { PATH: process.env.PATH ?? "", FAKE_MODE: "hang" },
      deadline: new Date(Date.now() + 300),
      killGraceMs: 200,
    });
    expect(r.timedOut).toBe(true);
    expect(Date.now() - t0).toBeLessThan(10_000);
  });

  it("reports a program that does not exist as a start error", async () => {
    const r = await runArgv({
      argv: ["/no/such/program-example"],
      env: {},
      deadline: future(),
    });
    expect(r.startError).not.toBeNull();
    expect(r.exitCode).toBeNull();
  });
});

describe("script runner", () => {
  const script = (mode = "ok", more = {}) =>
    createScriptRunner({
      id: "s",
      command: [TOOL, "deploy", "{stack}", "{revision}"],
      dryRunArgs: ["--dry-run"],
      ...base(mode),
      ...more,
    });

  it("substitutes per element and streams ordered plain lines", async () => {
    const { events, result } = await collect(script());
    expect(result.outcome).toBe("succeeded");
    const texts = events.map((e) => e.text);
    expect(texts).toContain("ARG[deploy]");
    expect(texts).toContain("ARG[shop]");
    expect(texts).toContain("ARG[r2]");
    expect(events.every((e) => e.kind === "line")).toBe(true);
    expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i));
  });

  it("replaces env values and configured patterns with ***", async () => {
    const { events } = await collect(script("ok", { redact: ["PLAY \\[\\w+\\]"] }));
    const all = events.map((e) => e.text).join("\n");
    expect(all).toContain("TOKEN is ***");
    expect(all).not.toContain(SECRET);
    expect(all).toContain("*** ***");
  });

  it("never passes an env var that is not allowlisted", async () => {
    const r = createScriptRunner({
      id: "s",
      command: ["/bin/sh", "-c", 'echo "[${NOT_ALLOWED:-none}]"'],
      ...base(),
    });
    const { events } = await collect(r);
    expect(events.map((e) => e.text)).toEqual(["[none]"]);
  });

  it("reads a JSON event line, and fails a run whose last structured event failed", async () => {
    const r = createScriptRunner({
      id: "s",
      command: ["/bin/sh", "-c", `echo '{"kind":"failed","text":"nope"}'`],
      ...base(),
    });
    const { events, result } = await collect(r);
    expect(events[0]).toMatchObject({ kind: "failed", text: "nope" });
    expect(result.outcome).toBe("failed");
    expect(result.exitCode).toBe(0);
  });

  it("ends a hung run at the runner's own deadline", async () => {
    const r = script("hang", { deadlineSec: 1 });
    const { result } = await collect(r);
    expect(result).toMatchObject({ outcome: "failed", timedOut: true });
  });

  it("ends as failed, not thrown, when the program cannot start", async () => {
    const r = createScriptRunner({ id: "s", command: ["/no/such/program-example"], ...base() });
    const { result } = await collect(r);
    expect(result.outcome).toBe("failed");
    expect(result.message).toContain("could not start");
  });

  it("refuses a value that could pass for an option, and an unknown placeholder", async () => {
    const r = script();
    await expect(
      r.deploy({ ...request, stack: "-rf" }, () => undefined, future()),
    ).rejects.toBeInstanceOf(PortError);
    expect(() => createScriptRunner({ id: "s", command: [TOOL, "{nope}"] })).toThrow(
      /docs\/deploy-runners\.md/,
    );
  });

  it("refuses a pattern that is not a regular expression at construction", () => {
    expect(() => script("ok", { redact: ["(bad"] })).toThrow(/regular expression/);
  });
});

describe("ansible runner", () => {
  const ansible = (mode = "ok") =>
    createAnsibleRunner({
      id: "a",
      command: [TOOL],
      playbook: "deploy.yml",
      inventory: "inv.example.internal",
      extraVars: "stack={stack} host={host}",
      args: ["--tags", "{stack}"],
      ...base(mode),
    });

  it("builds the playbook argument vector and reads ansible's output lines", async () => {
    const events: RunnerEvent[] = [];
    await ansible().deploy(request, (e) => void events.push(e), future());
    const texts = events.map((e) => e.text);
    expect(texts.filter((t) => t.startsWith("ARG["))).toEqual([
      "ARG[deploy.yml]",
      "ARG[-i]",
      "ARG[inv.example.internal]",
      "ARG[--extra-vars]",
      "ARG[stack=shop host=docker-example-01]",
      "ARG[--tags]",
      "ARG[shop]",
    ]);
    const kinds = events.map((e) => e.kind);
    expect(kinds).toEqual(expect.arrayContaining(["task-start", "changed", "ok", "skipped"]));
  });

  it("marks a fatal line failed and fails the deploy on a non-zero exit", async () => {
    const events: RunnerEvent[] = [];
    const r = await ansible("fail").deploy(request, (e) => void events.push(e), future());
    expect(events.some((e) => e.kind === "failed")).toBe(true);
    expect(r).toMatchObject({ outcome: "failed", exitCode: 2 });
  });

  it("adds --check --diff for the check preview only", async () => {
    const p = await ansible().preview(request, "check-diff", future());
    expect(p.text).toContain("ARG[--check]");
    expect(p.text).toContain("ARG[--diff]");
    const events: RunnerEvent[] = [];
    await ansible().deploy(request, (e) => void events.push(e), future());
    expect(events.map((e) => e.text)).not.toContain("ARG[--check]");
  });

  it("reads ansible-runner JSON events", async () => {
    const r = createAnsibleRunner({
      id: "a",
      command: [
        "/bin/sh",
        "-c",
        `echo '{"event":"runner_on_ok","stdout":"ok: [h]","event_data":{"res":{"changed":true}}}'`,
        "--",
      ],
      playbook: "x",
      ...base(),
    });
    const events: RunnerEvent[] = [];
    await r.deploy(request, (e) => void events.push(e), future());
    expect(events[0]).toMatchObject({ kind: "changed", text: "ok: [h]" });
  });
});

describe("compose runner", () => {
  it("runs the compose command through the transport prefix, in the stack's directory", async () => {
    const r = createComposeRunner({
      id: "c",
      transport: [TRANSPORT, "{host}"],
      command: [TOOL],
      directory: "/srv/stacks/{stack}",
      ...base(),
    });
    const events: RunnerEvent[] = [];
    await r.deploy(request, (e) => void events.push(e), future());
    const texts = events.map((e) => e.text);
    expect(texts[0]).toBe("TRANSPORT host=docker-example-01");
    expect(texts).toContain("ARG[--project-directory]");
    expect(texts).toContain("ARG[/srv/stacks/shop]");
    expect(texts).toContain("ARG[up]");
    expect(r.commandLine(request)).toBe(
      `${TRANSPORT} docker-example-01 ${TOOL} --project-directory /srv/stacks/shop up -d --remove-orphans`,
    );
  });

  it("offers compose-diff only and makes no preview itself", async () => {
    const r = createComposeRunner({ id: "c", directory: "/srv/{stack}", ...base() });
    expect(r.describe().previews).toEqual(["compose-diff"]);
    await expect(r.preview(request, "check-diff", future())).rejects.toBeInstanceOf(PortError);
  });
});
