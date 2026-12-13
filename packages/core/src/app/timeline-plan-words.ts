// The words a timeline row uses for a plan action and its main parameter (spec 099 D1). One table
// keyed by plan action, so a new action cannot be added without choosing its words. Everything
// here reads the plan record's own parameters, never the model's or a caller's raw text, and
// returns nothing for a parameter that is absent or not a plain value.
import type { PlanAction } from "../domain/plan.js";

/** What the words are built from: the plan's params, the first step's params, the target. */
export interface PlanWordsInput {
  readonly params: Readonly<Record<string, unknown>>;
  readonly stepParams?: Readonly<Record<string, unknown>> | undefined;
  readonly target?: Readonly<Record<string, unknown>> | null | undefined;
}

interface PlanWords {
  /** The action in words: "snapshot", "disk grow". */
  readonly label: string;
  /** The main parameter, ready to follow the label: `"pre-upgrade"`, `to 60 GiB`. Null: none. */
  readonly main?: (input: PlanWordsInput) => string | null;
}

const MAX_PARAM = 60;

const text = (v: unknown): string | null => {
  if (typeof v === "string" && v.trim() !== "") return v.replace(/\s+/g, " ").trim();
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return null;
};

const clip = (s: string): string => (s.length <= MAX_PARAM ? s : `${s.slice(0, MAX_PARAM - 1)}…`);

const quoted = (v: unknown): string | null => {
  const t = text(v);
  return t === null ? null : `"${clip(t)}"`;
};

/** One or two snapshot names, then a count of the rest. */
const names = (v: unknown): string | null => {
  if (!Array.isArray(v)) return null;
  const all = v.map(text).filter((n): n is string => n !== null);
  if (all.length === 0) return null;
  const shown = all.slice(0, 2).map((n) => `"${clip(n)}"`);
  return all.length > 2 ? `${shown.join(", ")} and ${all.length - 2} more` : shown.join(" and ");
};

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;

export const PLAN_WORDS: Readonly<Record<PlanAction, PlanWords>> = {
  "vm.start": { label: "start" },
  "vm.shutdown": { label: "shutdown" },
  "vm.reboot": { label: "reboot" },
  "snapshot.create": { label: "snapshot", main: (i) => quoted(i.params.name) },
  "snapshot.rollback": { label: "snapshot rollback", main: (i) => quoted(i.params.name) },
  "snapshot.delete": { label: "snapshot delete", main: (i) => names(i.params.names) },
  "vm.backup": {
    label: "backup",
    main: (i) => {
      const storage = text(i.params.storage);
      return storage === null ? null : `to ${clip(storage)}`;
    },
  },
  "workload.restart": { label: "restart" },
  "workload.stop": { label: "stop" },
  "drill.run": { label: "restore drill", main: (i) => quoted(i.params.subject) },
  "drill.cleanup": { label: "drill cleanup", main: (i) => quoted(i.params.targetId) },
  "vm.disk.grow": {
    label: "disk grow",
    main: (i) => {
      const disk = text(i.params.disk);
      const size = text(i.params.newSizeGiB);
      if (size === null) return disk;
      return `${disk === null ? "" : `${clip(disk)} `}to ${size} GiB`;
    },
  },
  "stack.deploy": { label: "stack deploy", main: (i) => quoted(i.target?.stack) },
  "stack.rollback": { label: "stack rollback", main: (i) => quoted(i.target?.stack) },
  "storage.remount": { label: "remount", main: (i) => quoted(i.params.mountPoint) },
  "host.patch": {
    label: "patch",
    main: (i) => {
      const count = i.stepParams?.count;
      const scope = i.params.scope === "security" ? "security update" : "update";
      return typeof count === "number" && Number.isInteger(count) && count >= 0
        ? `(${plural(count, scope)})`
        : i.params.scope === "security"
          ? "(security updates)"
          : null;
    },
  },
  // The command text is never echoed; the row names the host it ran on.
  "host.command": { label: "command", main: (i) => quoted(i.target?.name) },
  "node.updates.refresh": { label: "update-list refresh" },
  "route.sync": { label: "route sync", main: (i) => quoted(i.params.proxy) },
  "dns.sync": { label: "DNS sync", main: (i) => quoted(i.params.dns) },
  "iac.apply": {
    label: "IaC apply",
    main: (i) => quoted(i.params.workspace ?? i.params.proposal),
  },
  "ext.call": {
    label: "pass-through call",
    main: (i) => {
      const server = text(i.params.server);
      const tool = text(i.params.tool);
      return server !== null && tool !== null ? clip(`${server}.${tool}`) : tool;
    },
  },
  "cert.renew": { label: "certificate renewal", main: (i) => quoted(i.target?.name) },
  "network.scan": { label: "network scan", main: (i) => quoted(i.target?.name) },
  "device.adopt": { label: "device adoption", main: (i) => quoted(i.target?.name) },
  "device.ignore": { label: "device ignore", main: (i) => quoted(i.target?.name) },
};

export const isPlanAction = (v: unknown): v is PlanAction =>
  typeof v === "string" && Object.hasOwn(PLAN_WORDS, v);

/**
 * The action and its main parameter as one phrase: `snapshot "pre-upgrade"`, `disk grow scsi0 to
 * 60 GiB`, `reboot`. Null when the action is not one the table knows (it is never echoed).
 */
export const planPhrase = (action: unknown, input: PlanWordsInput): string | null => {
  if (!isPlanAction(action)) return null;
  const words = PLAN_WORDS[action];
  const main = words.main?.(input) ?? null;
  return main === null ? words.label : `${words.label} ${main}`;
};
