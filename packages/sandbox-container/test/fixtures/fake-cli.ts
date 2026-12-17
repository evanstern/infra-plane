// A scripted stand-in for `podman` / `docker` (spec 186 D7): the runner the adapter is given. It
// understands only the argv shapes the adapter sends, keeps containers in memory and records every
// call so tests assert the exact sequence. No real container runtime is involved.
import type { HostRunResult, SandboxHostRunner } from "@infra-plane/core";
import { packTar, unpackTar } from "../../src/tar.js";

export interface FxContainer {
  id: string;
  image: string;
  runtime: string;
  argv: string[];
  running: boolean;
  files: Map<string, Uint8Array>;
}

export type FxProgram = (
  args: string[],
  ctx: { cwd: string | undefined; env: Record<string, string> },
) => Partial<HostRunResult> | "slow";

export interface FakeCli extends SandboxHostRunner {
  readonly dialect: "podman" | "docker";
  readonly containers: Map<string, FxContainer>;
  readonly calls: string[][];
  /** Runtimes the CLI has registered. */
  runtimes: string[];
  images: string[];
  programs: Record<string, FxProgram>;
}

const ok = (r: Partial<HostRunResult> = {}): HostRunResult => ({
  exitCode: 0,
  stdout: "",
  stderr: "",
  timedOut: false,
  truncated: false,
  ...r,
});

const VALUE_FLAGS = new Set([
  "--name",
  "--pull",
  "--runtime",
  "--network",
  "--cap-drop",
  "--security-opt",
  "--pids-limit",
  "--user",
  "--cpus",
  "--memory",
  "--tmpfs",
  "--label",
]);

export const createFakeCli = (dialect: "podman" | "docker"): FakeCli => {
  const fake: FakeCli = {
    dialect,
    containers: new Map(),
    calls: [],
    runtimes: ["runc", "runsc"],
    images: ["registry.example.internal/check-tools@sha256:demo"],
    programs: {
      echo: (a) => ({ stdout: `${a.join(" ")}\n` }),
      fail: () => ({ exitCode: 3, stderr: "nope" }),
      sleep: () => "slow",
      mkdir: () => ({}),
      dmesg: () => ({ stdout: "[    0.000000] Starting gVisor...\n" }),
    },
    async run(argv, opts): Promise<HostRunResult> {
      fake.calls.push([...argv]);
      const [first, ...rest] = argv;
      if (first === "/bin/sh") return shell(rest, opts.stdin ?? "");
      const [verb, ...args] = rest;
      switch (verb) {
        case "info":
          return args.join(" ").includes("Runtimes")
            ? ok({
                stdout: JSON.stringify(Object.fromEntries(fake.runtimes.map((r) => [r, {}]))),
              })
            : ok({ stdout: JSON.stringify({ name: "crun", path: "/usr/bin/crun" }) });
        case "run":
          return runContainer(args);
        case "exec":
          return exec(args);
        case "kill": {
          const c = fake.containers.get(args[0] ?? "");
          if (!c) return missing(args[0] ?? "");
          c.running = false;
          return ok();
        }
        case "rm": {
          const id = args[args.length - 1] ?? "";
          if (!fake.containers.delete(id)) return missing(id);
          return ok();
        }
        case "ps":
          return ok({ stdout: [...fake.containers.keys()].join("\n") });
        default:
          return ok({ exitCode: 125, stderr: `unknown command ${verb ?? ""}` });
      }
    },
  };

  const missing = (id: string): HostRunResult =>
    dialect === "docker"
      ? ok({ exitCode: 1, stderr: `Error: No such container: ${id}` })
      : ok({ exitCode: 125, stderr: `no container with name or ID "${id}" found` });

  const runContainer = (args: string[]): HostRunResult => {
    const flags = new Map<string, string>();
    let i = 0;
    for (; i < args.length; i++) {
      const a = args[i] ?? "";
      if (VALUE_FLAGS.has(a)) {
        flags.set(a, args[i + 1] ?? "");
        i++;
        continue;
      }
      if (a.startsWith("-")) continue;
      break;
    }
    const image = args[i] ?? "";
    const runtime = flags.get("--runtime") ?? "runc";
    if (!fake.runtimes.includes(runtime)) {
      return ok({ exitCode: 125, stderr: `unknown or invalid runtime name: ${runtime}` });
    }
    if (!fake.images.includes(image) && flags.get("--pull") === "never") {
      return ok({ exitCode: 125, stderr: "image not known" });
    }
    const id = flags.get("--name") ?? "";
    fake.containers.set(id, {
      id,
      image,
      runtime,
      argv: args,
      running: true,
      files: new Map(),
    });
    return ok({ stdout: `${id}\n` });
  };

  const exec = (args: string[]): HostRunResult => {
    let cwd: string | undefined;
    const env: Record<string, string> = {};
    let i = 0;
    for (; i < args.length; i++) {
      const a = args[i];
      if (a === "-i") continue;
      if (a === "-w") cwd = args[++i];
      else if (a === "-e") {
        const [k = "", ...v] = (args[++i] ?? "").split("=");
        env[k] = v.join("=");
      } else break;
    }
    const id = args[i] ?? "";
    const [program = "", ...rest] = args.slice(i + 1);
    const c = fake.containers.get(id);
    if (!c) return missing(id);
    if (!c.running) return ok({ exitCode: 137, stderr: "container is not running" });
    const p = fake.programs[program];
    if (!p) return ok({ exitCode: 127, stderr: `${program}: not found` });
    if (program === "dmesg" && c.runtime !== "runsc") {
      return ok({ stdout: "Linux version 6.1.0\n" });
    }
    const r = p(rest, { cwd, env });
    return r === "slow" ? ok({ exitCode: -1, timedOut: true }) : ok(r);
  };

  const shell = (args: string[], stdin: string): HostRunResult => {
    // argv after /bin/sh: -c <script> sh <cli> cp <cp args...>
    const script = args[1] ?? "";
    const cpArgs = args.slice(5);
    if (script.includes("base64 -d")) {
      const [src, target = ""] = cpArgs;
      if (src !== "-") return ok({ exitCode: 1 });
      const [id = "", dir = ""] = target.split(":");
      const c = fake.containers.get(id);
      if (!c) return missing(id);
      const tar = Buffer.from(stdin, "base64");
      const name = tar.toString("latin1", 0, 100).replace(/\0.*$/, "");
      c.files.set(`${dir.replace(/\/$/, "")}/${name}`, unpackTar(tar, 4 * 1024 * 1024));
      return ok();
    }
    const [id = "", path = ""] = (cpArgs[0] ?? "").split(":");
    const c = fake.containers.get(id);
    if (!c) return missing(id);
    const bytes = c.files.get(path);
    if (!bytes) return ok({ stderr: "no such file" });
    const name = path.slice(path.lastIndexOf("/") + 1);
    return ok({ stdout: `${packTar(name, bytes, 0o644).toString("base64")}\n` });
  };

  return fake;
};
