// Sandbox configuration (spec 181 D4, D7, ADR-0136): IP_SANDBOX and its keys, and the check
// recipes file. Nothing is on by assumption: with IP_SANDBOX unset this returns null and any other
// IP_SANDBOX_* key is a problem. Problems name the variable, the rule and the doc page, never a
// value that could be a credential.
import {
  type SandboxLimits,
  type SandboxRecipe,
  sandboxRecipesFileSchema,
} from "@infra-plane/contracts";
import { parse as parseYaml } from "yaml";
import { z } from "zod";

export interface SandboxProxmoxConfig {
  /** The vmid of the template container to clone. */
  readonly template: number;
  readonly node: string;
  readonly vmidRange: { readonly from: number; readonly to: number };
  /** The bridge a sandbox with an allow-list gets; null: no network can be given. */
  readonly bridge: string | null;
  /** The host-access entity `pct` runs on (spec 181 D3). */
  readonly host: string;
  /** Storage the clone goes to; null: the template's. */
  readonly storage: string | null;
}

export interface SandboxContainerConfig {
  /** `podman`, `docker` or a path to either. */
  readonly cli: string;
  readonly runtime: string;
  readonly allowUnsandboxed: boolean;
  readonly images: readonly string[];
  readonly pull: "never" | "missing";
  readonly keepalive: readonly string[];
  readonly verify: boolean;
  /** The host-access entity the CLI runs on; null: the app's own host. */
  readonly host: string | null;
}

export interface SandboxFirecrackerConfig {
  readonly bin: string;
  readonly jailerBin: string;
  readonly useJailer: boolean;
  /** The jailer's unprivileged ids; null with the jailer off. */
  readonly uid: number | null;
  readonly gid: number | null;
  readonly kernel: string;
  readonly rootfs: string;
  readonly workdir: string;
  readonly imageName: string;
  /** The host-access entity the VMM runs on; null: the app's own host. */
  readonly host: string | null;
}

export interface SandboxConfig {
  readonly adapter: "fake" | "proxmox-lxc" | "container" | "firecracker";
  readonly maxOpen: number;
  readonly defaults: SandboxLimits;
  readonly execTimeoutSec: number;
  readonly proxmox: SandboxProxmoxConfig | null;
  readonly container: SandboxContainerConfig | null;
  readonly firecracker: SandboxFirecrackerConfig | null;
  readonly checksFile: string | null;
  readonly recipes: readonly SandboxRecipe[];
}

const docOf = (adapter: string): string => `docs/sandbox/${adapter}.md`;
const README = "docs/sandbox/README.md";

const int = (name: string, min: number, max: number, dflt: number) =>
  z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v === "") return dflt;
      if (!/^\d+$/.test(v.trim()) || Number(v) < min || Number(v) > max) {
        ctx.addIssue({ code: "custom", message: `must be a whole number from ${min} to ${max}` });
        return z.NEVER;
      }
      return Number(v);
    })
    .describe(name);

const schema = z.object({
  IP_SANDBOX: z.enum(["fake", "proxmox-lxc", "container", "firecracker"], {
    error: 'must be "fake", "proxmox-lxc", "container" or "firecracker"',
  }),
  IP_SANDBOX_MAX_OPEN: int("max open", 1, 50, 2),
  IP_SANDBOX_CPU: int("cpu", 1, 64, 1),
  IP_SANDBOX_MEMORY_MB: int("memory", 16, 1_048_576, 512),
  IP_SANDBOX_DISK_MB: int("disk", 16, 10_485_760, 2048),
  IP_SANDBOX_IDLE_SEC: int("idle", 10, 86_400, 600),
  IP_SANDBOX_EXEC_TIMEOUT_SEC: int("exec timeout", 1, 600, 60),
});

const PROXMOX_KEYS = [
  "IP_SANDBOX_PROXMOX_TEMPLATE",
  "IP_SANDBOX_PROXMOX_NODE",
  "IP_SANDBOX_PROXMOX_VMID_RANGE",
  "IP_SANDBOX_PROXMOX_BRIDGE",
  "IP_SANDBOX_PROXMOX_HOST",
  "IP_SANDBOX_PROXMOX_STORAGE",
] as const;
const CONTAINER_KEYS = [
  "IP_SANDBOX_CONTAINER_CLI",
  "IP_SANDBOX_CONTAINER_RUNTIME",
  "IP_SANDBOX_CONTAINER_ALLOW_UNSANDBOXED",
  "IP_SANDBOX_CONTAINER_IMAGES",
  "IP_SANDBOX_CONTAINER_PULL",
  "IP_SANDBOX_CONTAINER_KEEPALIVE",
  "IP_SANDBOX_CONTAINER_VERIFY",
  "IP_SANDBOX_CONTAINER_HOST",
] as const;
const FIRECRACKER_KEYS = [
  "IP_SANDBOX_FC_HOST",
  "IP_SANDBOX_FC_BIN",
  "IP_SANDBOX_FC_JAILER_BIN",
  "IP_SANDBOX_FC_USE_JAILER",
  "IP_SANDBOX_FC_UID",
  "IP_SANDBOX_FC_GID",
  "IP_SANDBOX_FC_KERNEL",
  "IP_SANDBOX_FC_ROOTFS",
  "IP_SANDBOX_FC_WORKDIR",
  "IP_SANDBOX_FC_IMAGE_NAME",
] as const;
const IMAGE_REF = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,255}$/;
const RUNTIME_NAME = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/;
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

// Spec 187 D1. A binary is a name or a path; a path is absolute and plain (no `..`, no spaces, no
// characters a socat address or a shell could read as syntax).
const FC_BINARY = /^[A-Za-z0-9._-]+$|^\/[A-Za-z0-9._/+-]{1,200}$/;
const FC_PATH = /^\/[A-Za-z0-9._/+-]{1,200}$/;
const fcPath = (what: string) =>
  z
    .string({ error: `is required: ${what}` })
    .regex(FC_PATH, "must be an absolute path made of letters, digits and . _ / + -")
    .refine((p) => !p.split("/").includes(".."), "may not hold `..`");
const fcBinary = z
  .string()
  .regex(FC_BINARY, "must be a program name or an absolute path without spaces")
  .refine((p) => !p.split("/").includes(".."), "may not hold `..`");
const fcOnOff = z.enum(["on", "off"], { error: 'must be "on" or "off"' });
const fcId = z
  .string()
  .regex(/^[1-9]\d{0,9}$/, "must be a whole number above 0")
  .transform(Number)
  .refine((n) => n <= 4_294_967_294, "must be at most 4294967294");
const fcSchema = z
  .object({
    IP_SANDBOX_FC_HOST: z
      .string()
      .regex(NAME, "must be a plain name (letters, digits, . _ -)")
      .optional(),
    IP_SANDBOX_FC_BIN: fcBinary.default("firecracker"),
    IP_SANDBOX_FC_JAILER_BIN: fcBinary.default("jailer"),
    IP_SANDBOX_FC_USE_JAILER: fcOnOff.default("on"),
    IP_SANDBOX_FC_UID: fcId.optional(),
    IP_SANDBOX_FC_GID: fcId.optional(),
    IP_SANDBOX_FC_KERNEL: fcPath("the path of the guest kernel"),
    IP_SANDBOX_FC_ROOTFS: fcPath("the path of the read-only base ext4 image"),
    IP_SANDBOX_FC_WORKDIR: fcPath("the host directory for per-sandbox state"),
    IP_SANDBOX_FC_IMAGE_NAME: z
      .string()
      .regex(IMAGE_REF, "must be an image name")
      .default("firecracker-base"),
  })
  .superRefine((v, ctx) => {
    const jailer = v.IP_SANDBOX_FC_USE_JAILER === "on";
    for (const k of ["IP_SANDBOX_FC_UID", "IP_SANDBOX_FC_GID"] as const) {
      if (jailer && v[k] === undefined) {
        ctx.addIssue({ code: "custom", path: [k], message: "is required while the jailer is on" });
      }
      if (!jailer && v[k] !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: [k],
          message: "is only used while IP_SANDBOX_FC_USE_JAILER is on",
        });
      }
    }
  });

export type ReadFile = (path: string) => string;

export const parseSandboxConfig = (
  values: Readonly<Record<string, string | undefined>>,
  read: ReadFile,
  problems: string[],
  production: boolean,
): SandboxConfig | null => {
  const set = (k: string): string | undefined =>
    values[k] === undefined || values[k] === "" ? undefined : values[k];
  const keys = Object.keys(values).filter(
    (k) => k.startsWith("IP_SANDBOX") && set(k) !== undefined,
  );
  if (set("IP_SANDBOX") === undefined) {
    for (const k of keys) problems.push(`${k}: is only used with IP_SANDBOX; see ${README}`);
    return null;
  }
  const parsed = schema.safeParse(values);
  if (!parsed.success) {
    const adapter = set("IP_SANDBOX");
    const doc =
      adapter === "fake" ||
      adapter === "proxmox-lxc" ||
      adapter === "container" ||
      adapter === "firecracker"
        ? docOf(adapter)
        : README;
    for (const i of parsed.error.issues) {
      problems.push(`${String(i.path[0])}: ${i.message}; see ${doc}`);
    }
    return null;
  }
  const e = parsed.data;
  const doc = docOf(e.IP_SANDBOX);
  const start = problems.length;
  if (e.IP_SANDBOX === "fake" && production) {
    problems.push(`IP_SANDBOX: fake is not allowed when NODE_ENV=production; see ${doc}`);
  }
  let proxmox: SandboxProxmoxConfig | null = null;
  if (e.IP_SANDBOX === "proxmox-lxc") {
    const need = (k: (typeof PROXMOX_KEYS)[number]): string | undefined => {
      const v = set(k);
      if (v === undefined)
        problems.push(`${k}: is required with IP_SANDBOX=proxmox-lxc; see ${doc}`);
      return v;
    };
    const template = need("IP_SANDBOX_PROXMOX_TEMPLATE");
    const node = need("IP_SANDBOX_PROXMOX_NODE");
    const range = need("IP_SANDBOX_PROXMOX_VMID_RANGE");
    const host = need("IP_SANDBOX_PROXMOX_HOST");
    const bridge = set("IP_SANDBOX_PROXMOX_BRIDGE");
    const storage = set("IP_SANDBOX_PROXMOX_STORAGE");
    if (template !== undefined && !/^[1-9]\d{2,8}$/.test(template)) {
      problems.push(`IP_SANDBOX_PROXMOX_TEMPLATE: must be a container id such as 9000; see ${doc}`);
    }
    for (const [k, v] of [
      ["IP_SANDBOX_PROXMOX_NODE", node],
      ["IP_SANDBOX_PROXMOX_HOST", host],
      ["IP_SANDBOX_PROXMOX_BRIDGE", bridge],
      ["IP_SANDBOX_PROXMOX_STORAGE", storage],
    ] as const) {
      if (v !== undefined && !NAME.test(v)) {
        problems.push(`${k}: must be a plain name (letters, digits, . _ -); see ${doc}`);
      }
    }
    let vmidRange: { from: number; to: number } | null = null;
    if (range !== undefined) {
      const m = /^(\d+)-(\d+)$/.exec(range.trim());
      const from = Number(m?.[1]);
      const to = Number(m?.[2]);
      if (!m || from < 100 || to > 999_999_999 || from > to || to - from + 1 > 100) {
        problems.push(
          `IP_SANDBOX_PROXMOX_VMID_RANGE: must be a range of container ids such as 9000-9009 (at most 100); see ${doc}`,
        );
      } else {
        vmidRange = { from, to };
        if (template !== undefined && Number(template) >= from && Number(template) <= to) {
          problems.push(
            `IP_SANDBOX_PROXMOX_TEMPLATE: the template must be outside IP_SANDBOX_PROXMOX_VMID_RANGE; see ${doc}`,
          );
        }
      }
    }
    if (problems.length === start && template && node && host && vmidRange) {
      proxmox = {
        template: Number(template),
        node,
        vmidRange,
        bridge: bridge ?? null,
        host,
        storage: storage ?? null,
      };
    }
  } else {
    for (const k of PROXMOX_KEYS) {
      if (set(k) !== undefined)
        problems.push(`${k}: is only used with IP_SANDBOX=proxmox-lxc; see ${doc}`);
    }
  }
  let container: SandboxContainerConfig | null = null;
  if (e.IP_SANDBOX === "container") {
    const bad = (k: string, m: string) => problems.push(`${k}: ${m}; see ${doc}`);
    const onOff = (k: string, dflt: boolean): boolean => {
      const v = set(k);
      if (v === undefined) return dflt;
      if (v === "on" || v === "off") return v === "on";
      bad(k, 'must be "on" or "off"');
      return dflt;
    };
    const cli = set("IP_SANDBOX_CONTAINER_CLI");
    if (cli === undefined) {
      bad("IP_SANDBOX_CONTAINER_CLI", "is required with IP_SANDBOX=container (podman or docker)");
    } else if (!/^[A-Za-z0-9._/-]{1,200}$/.test(cli) || !/(podman|docker)[^/]*$/.test(cli)) {
      bad("IP_SANDBOX_CONTAINER_CLI", "must be podman or docker, or a path to one of them");
    }
    const runtime = set("IP_SANDBOX_CONTAINER_RUNTIME") ?? "runsc";
    if (!RUNTIME_NAME.test(runtime)) {
      bad("IP_SANDBOX_CONTAINER_RUNTIME", "must be a runtime name such as runsc");
    }
    const allowUnsandboxed = onOff("IP_SANDBOX_CONTAINER_ALLOW_UNSANDBOXED", false);
    if (runtime !== "runsc" && !allowUnsandboxed) {
      bad(
        "IP_SANDBOX_CONTAINER_RUNTIME",
        `${runtime} is not gVisor; set IP_SANDBOX_CONTAINER_ALLOW_UNSANDBOXED=on to allow it`,
      );
    }
    const imagesRaw = set("IP_SANDBOX_CONTAINER_IMAGES");
    const images = (imagesRaw ?? "")
      .split(",")
      .map((i) => i.trim())
      .filter((i) => i !== "");
    if (imagesRaw === undefined || images.length === 0) {
      bad("IP_SANDBOX_CONTAINER_IMAGES", "is required: a comma list of allowed image references");
    } else if (images.some((i) => !IMAGE_REF.test(i))) {
      bad("IP_SANDBOX_CONTAINER_IMAGES", "has an entry that is not an image reference");
    }
    const pullRaw = set("IP_SANDBOX_CONTAINER_PULL") ?? "never";
    if (pullRaw !== "never" && pullRaw !== "missing") {
      bad("IP_SANDBOX_CONTAINER_PULL", 'must be "never" or "missing"');
    }
    const keepaliveRaw = set("IP_SANDBOX_CONTAINER_KEEPALIVE");
    const keepalive = (keepaliveRaw ?? "sleep infinity").split(/\s+/).filter((a) => a !== "");
    if (keepalive.length === 0) {
      bad("IP_SANDBOX_CONTAINER_KEEPALIVE", "must be a command such as `sleep infinity`");
    }
    const verify = onOff("IP_SANDBOX_CONTAINER_VERIFY", true);
    const host = set("IP_SANDBOX_CONTAINER_HOST");
    if (host !== undefined && !NAME.test(host)) {
      bad("IP_SANDBOX_CONTAINER_HOST", "must be a plain name (letters, digits, . _ -)");
    }
    if (problems.length === start && cli !== undefined) {
      container = {
        cli,
        runtime,
        allowUnsandboxed,
        images,
        pull: pullRaw as "never" | "missing",
        keepalive,
        verify,
        host: host ?? null,
      };
    }
  } else {
    for (const k of CONTAINER_KEYS) {
      if (set(k) !== undefined)
        problems.push(`${k}: is only used with IP_SANDBOX=container; see ${doc}`);
    }
  }
  let firecracker: SandboxFirecrackerConfig | null = null;
  if (e.IP_SANDBOX === "firecracker") {
    const given = Object.fromEntries(
      FIRECRACKER_KEYS.flatMap((k) => (set(k) === undefined ? [] : [[k, set(k)]])),
    );
    const r = fcSchema.safeParse(given);
    if (!r.success) {
      for (const i of r.error.issues) {
        problems.push(`${String(i.path[0] ?? "IP_SANDBOX")}: ${i.message}; see ${doc}`);
      }
    } else if (problems.length === start) {
      const v = r.data;
      firecracker = {
        bin: v.IP_SANDBOX_FC_BIN,
        jailerBin: v.IP_SANDBOX_FC_JAILER_BIN,
        useJailer: v.IP_SANDBOX_FC_USE_JAILER === "on",
        uid: v.IP_SANDBOX_FC_UID ?? null,
        gid: v.IP_SANDBOX_FC_GID ?? null,
        kernel: v.IP_SANDBOX_FC_KERNEL,
        rootfs: v.IP_SANDBOX_FC_ROOTFS,
        workdir: v.IP_SANDBOX_FC_WORKDIR,
        imageName: v.IP_SANDBOX_FC_IMAGE_NAME,
        host: v.IP_SANDBOX_FC_HOST ?? null,
      };
    }
  } else {
    for (const k of FIRECRACKER_KEYS) {
      if (set(k) !== undefined)
        problems.push(`${k}: is only used with IP_SANDBOX=firecracker; see ${doc}`);
    }
  }
  let recipes: SandboxRecipe[] = [];
  const checksFile = set("IP_SANDBOX_CHECKS_FILE") ?? null;
  if (checksFile !== null) {
    const at = (m: string) =>
      problems.push(`IP_SANDBOX_CHECKS_FILE: ${checksFile}: ${m}; see ${README}`);
    let raw: unknown;
    try {
      raw = parseYaml(read(checksFile));
    } catch (err) {
      at(
        `the file ${err instanceof Error && err.name.startsWith("YAML") ? "is not valid YAML" : "cannot be read"}`,
      );
    }
    if (raw !== undefined) {
      const r = sandboxRecipesFileSchema.safeParse(raw);
      if (!r.success) {
        for (const i of r.error.issues) {
          at(`${i.path.length ? `${i.path.join(".")}: ` : ""}${i.message}`);
        }
      } else {
        const seen = new Set<string>();
        for (const rec of r.data.recipes) {
          if (seen.has(rec.id)) at(`recipe "${rec.id}" is listed twice`);
          seen.add(rec.id);
          if (rec.applies.runner !== undefined && rec.applies.family !== "stack") {
            at(`recipe "${rec.id}": applies.runner is only for the stack family`);
          }
        }
        recipes = r.data.recipes;
      }
    }
  }
  if (problems.length > start) return null;
  return {
    adapter: e.IP_SANDBOX,
    maxOpen: e.IP_SANDBOX_MAX_OPEN,
    defaults: {
      cpu: e.IP_SANDBOX_CPU,
      memoryMb: e.IP_SANDBOX_MEMORY_MB,
      diskMb: e.IP_SANDBOX_DISK_MB,
      idleSec: e.IP_SANDBOX_IDLE_SEC,
    },
    execTimeoutSec: e.IP_SANDBOX_EXEC_TIMEOUT_SEC,
    proxmox,
    container,
    firecracker,
    checksFile,
    recipes,
  };
};
