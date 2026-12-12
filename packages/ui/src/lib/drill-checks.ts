// How a drill's checks read on screen (spec 067 D8, D9). Mirrors the wording of
// packages/core/src/app/drills/checks.ts (summaryOfCheck, loginOfCheck), because the plan card
// reads the checks out of the plan's `drill.check` step and the UI cannot import the core.
// Only a secret's environment variable NAME is ever shown; the plan holds no value.

export interface DrillCheckRow {
  kind: string;
  /** What the check does, one line. */
  summary: string;
  /** How it logs in ("as local user postgres", "with secret NAME"); null when it does not. */
  login: string | null;
  advisory: boolean;
}

/** What the unpack check of a service drill does (spec 082), after the word "unpack". */
export const UNPACK_SUMMARY = "the archive into the scratch folder";

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

const summaryOf = (c: Record<string, unknown>): string => {
  switch (c.kind) {
    case "boot":
      return "boot";
    case "agent":
      return "guest agent answers";
    case "unpack":
      return UNPACK_SUMMARY;
    case "file":
      return c.sha256 === undefined ? `file ${str(c.path)}` : `file ${str(c.path)}, checksum`;
    case "command":
      return `run ${(Array.isArray(c.argv) ? c.argv : []).map(String).join(" ")}`.slice(0, 160);
    case "http":
      return `GET ${str(c.url)}, expect ${typeof c.status === "number" ? c.status : 200}`.slice(
        0,
        160,
      );
    case "database":
      return `${str(c.engine)}${c.database ? ` ${str(c.database)}` : ""}: ${str(c.query)}`
        .replace(/\s+/g, " ")
        .slice(0, 160);
    default:
      return str(c.kind);
  }
};

const loginOf = (c: Record<string, unknown>): string | null => {
  if (c.kind !== "command" && c.kind !== "database") return null;
  const user = c.runAs === undefined ? null : `as local user ${str(c.runAs)}`;
  const secret = isRecord(c.secret) ? `with secret ${str(c.secret.env)}` : null;
  if (user && secret) return `${user} ${secret}`;
  return user ?? secret ?? "as the guest agent's user";
};

/** The checks a drill plan's `drill.check` step holds, in order; empty for any other plan. */
export function drillCheckRowsOf(
  steps: readonly { kind: string; params: Record<string, unknown> }[],
): DrillCheckRow[] {
  const params = steps.find((s) => s.kind === "drill.check")?.params;
  if (!params || !Array.isArray(params.checks)) return [];
  return params.checks.filter(isRecord).map((c) => ({
    kind: str(c.kind),
    summary: summaryOf(c),
    login: loginOf(c),
    advisory: c.required === false,
  }));
}
