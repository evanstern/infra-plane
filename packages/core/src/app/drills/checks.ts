// In-guest drill checks (spec 067, ADR-0046): the `command`, `http` and `database` kinds, the
// database driver registry, and the runner that retries a check until it passes or its window
// closes. Adapters supply only `exec` (run one command in the guest through the guest agent); the
// drivers, the http client fallback, the output rules and the credential rule live here, so every
// adapter behaves the same.
//
// The credential rule: a secret value arrives in `DrillSecrets`, goes into one command's `env`
// under the driver's variable (PGPASSWORD, MYSQL_PWD) and nowhere else. Every string this module
// returns has the value (and credential-shaped text) removed.
import { redactSecrets } from "../../domain/redact.js";
import {
  DRILL_EXEC_CHECK_KINDS,
  type DrillCheck,
  type DrillCheckResult,
  type DrillExecCheckKind,
  type DrillExecFn,
  type DrillExecResult,
  type DrillSecrets,
} from "../../ports/drill-target.js";

/** The checks that run a command in the guest. */
export type DrillExecCheck = Extract<DrillCheck, { readonly kind: DrillExecCheckKind }>;

export const isExecCheck = (c: DrillCheck): c is DrillExecCheck =>
  (DRILL_EXEC_CHECK_KINDS as readonly string[]).includes(c.kind);

/** A failed required check fails the proof; an advisory one is only listed (spec 067 D6). */
export const isRequired = (c: DrillCheck): boolean =>
  !isExecCheck(c) || (c as { required?: boolean }).required !== false;

export const DEFAULT_RETRY_SEC = 120;
export const DEFAULT_TIMEOUT_SEC = 30;
/** Evidence per check, in characters (spec 067 D7). */
export const EVIDENCE_LIMIT = 1024;
/** The first cell a database check keeps. */
export const FIRST_CELL_LIMIT = 200;
const DETAIL_CELL_LIMIT = 60;
const OUTPUT_READ_LIMIT = 64 * 1024;
const DETAIL_ERR_LIMIT = 100;
const DEFAULT_PAUSE_MS = 2000;

/** A database driver: how one engine's own client is called, and how its output reads. */
export interface DatabaseDriver {
  readonly engine: string;
  /** The program in the guest, for "psql not found". */
  readonly client: string;
  /** The environment variable the client reads its password from; null when it has none. */
  readonly passwordVar: string | null;
  /** The argv for one query. */
  argv(check: Extract<DrillCheck, { kind: "database" }>): string[];
}

const TAB = "\t";

/** The first driver set. A new engine is a new entry here (spec 067 D3). */
export const DATABASE_DRIVERS: Readonly<Record<string, DatabaseDriver>> = {
  postgres: {
    engine: "postgres",
    client: "psql",
    passwordVar: "PGPASSWORD",
    argv: (c) => [
      "psql",
      "-X",
      "-w",
      "-A",
      "-t",
      "-q",
      "-v",
      "ON_ERROR_STOP=1",
      "-F",
      TAB,
      ...(c.user === undefined ? [] : ["-U", c.user]),
      ...(c.database === undefined ? [] : ["-d", c.database]),
      "-c",
      c.query,
    ],
  },
  mysql: {
    engine: "mysql",
    client: "mysql",
    passwordVar: "MYSQL_PWD",
    argv: (c) => [
      "mysql",
      "--batch",
      "--skip-column-names",
      ...(c.user === undefined ? [] : ["-u", c.user]),
      ...(c.database === undefined ? [] : ["-D", c.database]),
      "-e",
      c.query,
    ],
  },
  sqlite: {
    engine: "sqlite",
    client: "sqlite3",
    passwordVar: null,
    argv: (c) => [
      "sqlite3",
      "-batch",
      "-readonly",
      "-noheader",
      "-separator",
      TAB,
      c.database ?? "",
      c.query,
    ],
  },
};

export const DATABASE_ENGINES: readonly string[] = Object.keys(DATABASE_DRIVERS);

/** The rows of a client's tab-separated output: how many, and the first cell. */
export const parseRows = (stdout: string): { rows: number; first: string | null } => {
  const lines = stdout.split("\n").filter((l, i, all) => !(l === "" && i === all.length - 1));
  const nonEmpty = lines.filter((l) => l !== "");
  if (nonEmpty.length === 0) return { rows: 0, first: null };
  return { rows: nonEmpty.length, first: (nonEmpty[0] ?? "").split(TAB)[0] ?? "" };
};

const curlArgv = (url: string, timeoutSec: number): string[] => [
  "curl",
  "-sS",
  "-m",
  String(timeoutSec),
  "-w",
  "\\n%{http_code}",
  "--",
  url,
];
const wgetArgv = (url: string, timeoutSec: number): string[] => [
  "wget",
  "-q",
  "-S",
  "-O",
  "-",
  "--content-on-error",
  "-T",
  String(timeoutSec),
  "--",
  url,
];

/** Hosts an http check may name: the guest itself. */
export const LOCAL_HTTP_HOSTS: readonly string[] = ["localhost", "127.0.0.1", "[::1]"];

/** The words a check goes by in results and the proof: `command ls`, `http <url>`. */
export const labelOfCheck = (c: DrillCheck): string => {
  switch (c.kind) {
    case "file":
      return `file ${c.path}`;
    case "command":
      return `command ${c.argv[0] ?? ""}`.slice(0, 120);
    case "http":
      return `http ${c.url}`.slice(0, 120);
    case "database":
      return `database ${c.engine}`;
    default:
      return c.kind;
  }
};

/** How a check logs in, for the plan preview (spec 067 D8). Null when it does not. */
export const loginOfCheck = (c: DrillCheck): string | null => {
  if (c.kind !== "command" && c.kind !== "database") return null;
  const user = c.runAs === undefined ? null : `as local user ${c.runAs}`;
  const secret = c.secret === undefined ? null : `with secret ${c.secret.env}`;
  if (user && secret) return `${user} ${secret}`;
  return user ?? secret ?? "as the guest agent's user";
};

/** One line saying what a check does, for the Backups tab and the plan preview. */
export const summaryOfCheck = (c: DrillCheck): string => {
  switch (c.kind) {
    case "command":
      return `run ${c.argv.join(" ")}`.slice(0, 160);
    case "http":
      return `GET ${c.url}, expect ${c.status ?? 200}`.slice(0, 160);
    case "database":
      return `${c.engine}${c.database ? ` ${c.database}` : ""}: ${c.query}`
        .replace(/\s+/g, " ")
        .slice(0, 160);
    case "file":
      return c.sha256 === undefined ? `file ${c.path}` : `file ${c.path}, checksum`;
    default:
      return c.kind;
  }
};

/** The check as the plan preview lists it: its summary, how it logs in, and "advisory". */
export const describeCheck = (c: DrillCheck): string => {
  const notes = [loginOfCheck(c), isRequired(c) ? null : "advisory"].filter(
    (x): x is string => x !== null,
  );
  return notes.length === 0 ? summaryOfCheck(c) : `${summaryOfCheck(c)} (${notes.join(", ")})`;
};

export interface ExecRunContext {
  readonly exec: DrillExecFn;
  /** The resolved secrets, by environment variable name. */
  readonly secrets: DrillSecrets;
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
  /** Pause between attempts. Default 2000 ms. */
  readonly pauseMs?: number;
}

interface Attempt {
  readonly ok: boolean;
  readonly detail: string;
  readonly evidence?: string;
  /** True when trying again cannot help (the client is missing, the regular expression is bad). */
  readonly final?: boolean;
}

const fail = (detail: string, evidence?: string, final = false): Attempt => ({
  ok: false,
  detail,
  ...(evidence === undefined ? {} : { evidence }),
  ...(final ? { final } : {}),
});

/** Text safe to keep: secret values and credential-shaped text removed, control characters gone. */
const cleanOf =
  (secrets: DrillSecrets) =>
  (text: string): string => {
    let out = text;
    for (const v of Object.values(secrets)) {
      if (v !== "") out = out.split(v).join("[redacted]");
    }
    return (
      redactSecrets(out)
        // biome-ignore lint/suspicious/noControlCharactersInRegex: removing them is the point
        .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
    );
  };

const oneLine = (text: string, max: number): string => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
};

const compile = (pattern: string): RegExp | null => {
  try {
    return new RegExp(pattern);
  } catch {
    return null;
  }
};

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** The outcome of a command that did not exit: shared by the three kinds. */
const notExited = (
  res: Exclude<DrillExecResult, { kind: "exited" }>,
  timeoutSec: number,
): Attempt => {
  switch (res.kind) {
    case "timeout":
      return fail(`timed out after ${timeoutSec} s`);
    case "no-agent":
      return fail("the guest agent did not answer");
    case "not-found":
      return fail("the program was not found in the guest", undefined, true);
  }
};

/** Runs one check, retrying until it passes, cannot pass, or its `retrySec` window closes. */
export const runExecCheck = async (
  check: DrillExecCheck,
  ctx: ExecRunContext,
): Promise<DrillCheckResult> => {
  const clean = cleanOf(ctx.secrets);
  const timeoutSec = check.timeoutSec ?? DEFAULT_TIMEOUT_SEC;
  const retryMs = (check.retrySec ?? DEFAULT_RETRY_SEC) * 1000;
  const pause = ctx.pauseMs ?? DEFAULT_PAUSE_MS;
  const secretEnv = "secret" in check ? check.secret?.env : undefined;
  const done = (a: Attempt): DrillCheckResult => ({
    check,
    status: a.ok ? "passed" : "failed",
    detail: oneLine(clean(a.detail), 200),
    ...(a.evidence === undefined || a.evidence === ""
      ? {}
      : { evidence: clean(a.evidence).slice(0, EVIDENCE_LIMIT) }),
  });
  if (secretEnv !== undefined && !ctx.secrets[secretEnv]) {
    return done(fail(`secret ${secretEnv} is not set`));
  }

  const out = (res: Extract<DrillExecResult, { kind: "exited" }>) => ({
    stdout: res.stdout.slice(0, OUTPUT_READ_LIMIT),
    stderr: res.stderr.slice(0, OUTPUT_READ_LIMIT),
  });

  const command = async (c: Extract<DrillExecCheck, { kind: "command" }>): Promise<Attempt> => {
    const res = await ctx.exec({
      argv: c.argv,
      ...(c.runAs === undefined ? {} : { runAs: c.runAs }),
      env: {},
      timeoutSec,
    });
    if (res.kind === "not-found") {
      return fail(`${c.argv[0] ?? "the program"} was not found in the guest`, undefined, true);
    }
    if (res.kind !== "exited") return notExited(res, timeoutSec);
    const { stdout, stderr } = out(res);
    const want = c.exitCode ?? 0;
    const evidence = res.exitCode === want ? stdout : `${stdout}\n${stderr}`.trim();
    if (res.exitCode !== want) {
      return fail(`exit ${res.exitCode}, expected ${want}`, evidence);
    }
    if (c.stdoutMatches !== undefined) {
      const re = compile(c.stdoutMatches);
      if (!re) return fail("stdoutMatches is not a valid regular expression", undefined, true);
      if (!re.test(stdout)) return fail(`exit ${res.exitCode}, output did not match`, evidence);
      return { ok: true, detail: `exit ${res.exitCode}, output matched`, evidence };
    }
    return { ok: true, detail: `exit ${res.exitCode}`, evidence };
  };

  const http = async (c: Extract<DrillExecCheck, { kind: "http" }>): Promise<Attempt> => {
    let client: "curl" | "wget" = "curl";
    let res = await ctx.exec({ argv: curlArgv(c.url, timeoutSec), env: {}, timeoutSec });
    if (res.kind === "not-found" || (res.kind === "exited" && res.exitCode === 127)) {
      client = "wget";
      res = await ctx.exec({ argv: wgetArgv(c.url, timeoutSec), env: {}, timeoutSec });
      if (res.kind === "not-found" || (res.kind === "exited" && res.exitCode === 127)) {
        return fail("no HTTP client in the guest", undefined, true);
      }
    }
    if (res.kind !== "exited") return notExited(res, timeoutSec);
    const { stdout, stderr } = out(res);
    let status: number | null = null;
    let body = stdout;
    if (client === "curl") {
      const cut = stdout.lastIndexOf("\n");
      const code = Number(stdout.slice(cut + 1).trim());
      if (cut >= 0 && Number.isInteger(code) && code > 0) {
        status = code;
        body = stdout.slice(0, cut);
      }
    } else {
      const all = [...stderr.matchAll(/^\s*HTTP\/\d(?:\.\d)?\s+(\d{3})/gm)];
      const last = all[all.length - 1];
      if (last?.[1] !== undefined) status = Number(last[1]);
    }
    if (status === null) {
      return fail(`no answer (${client} exit ${res.exitCode})`, stderr || undefined);
    }
    const want = c.status ?? 200;
    const evidence = `status ${status}\n${body}`;
    if (status !== want) return fail(`status ${status}, expected ${want}`, evidence);
    if (c.bodyMatches !== undefined) {
      const re = compile(c.bodyMatches);
      if (!re) return fail("bodyMatches is not a valid regular expression", undefined, true);
      if (!re.test(body)) return fail(`status ${status}, body did not match`, evidence);
      return { ok: true, detail: `status ${status}, body matched`, evidence };
    }
    return { ok: true, detail: `status ${status}`, evidence };
  };

  const database = async (c: Extract<DrillExecCheck, { kind: "database" }>): Promise<Attempt> => {
    const driver = DATABASE_DRIVERS[c.engine];
    if (!driver) return fail(`unknown database engine ${c.engine}`, undefined, true);
    let env: Record<string, string> = {};
    if (c.secret !== undefined) {
      if (driver.passwordVar === null) {
        return fail(`${c.engine} has no password variable; remove the secret`, undefined, true);
      }
      env = { [driver.passwordVar]: ctx.secrets[c.secret.env] ?? "" };
    }
    const res = await ctx.exec({
      argv: driver.argv(c),
      ...(c.runAs === undefined ? {} : { runAs: c.runAs }),
      env,
      timeoutSec,
    });
    if (res.kind === "not-found" || (res.kind === "exited" && res.exitCode === 127)) {
      return fail(`${driver.client} not found`, undefined, true);
    }
    if (res.kind !== "exited") return notExited(res, timeoutSec);
    const { stdout, stderr } = out(res);
    if (res.exitCode !== 0) {
      const line = stderr.split("\n").find((l) => l.trim() !== "") ?? "";
      return fail(
        `query failed (exit ${res.exitCode})${line ? `: ${oneLine(clean(line), DETAIL_ERR_LIMIT)}` : ""}`,
        stderr,
      );
    }
    const { rows, first } = parseRows(stdout);
    const cell = first === null ? null : first.slice(0, FIRST_CELL_LIMIT);
    const evidence = `rows: ${rows}${cell === null ? "" : `\nfirst value: ${cell}`}`;
    const shown = `${plural(rows, "row", "rows")}${cell === null ? "" : `, first value ${oneLine(cell, DETAIL_CELL_LIMIT)}`}`;
    const atLeast = c.rowsAtLeast ?? 1;
    if (rows < atLeast) return fail(`${shown}, expected at least ${atLeast}`, evidence);
    if (c.valueMatches !== undefined) {
      const re = compile(c.valueMatches);
      if (!re) return fail("valueMatches is not a valid regular expression", undefined, true);
      if (!re.test(first ?? "")) return fail(`${shown}, first value did not match`, evidence);
    }
    return { ok: true, detail: shown, evidence };
  };

  const once = (): Promise<Attempt> => {
    switch (check.kind) {
      case "command":
        return command(check);
      case "http":
        return http(check);
      case "database":
        return database(check);
    }
  };

  const start = ctx.now();
  for (;;) {
    const a = await once();
    if (a.ok || a.final === true) return done(a);
    if (ctx.now() + pause > start + retryMs) return done(a);
    await ctx.sleep(pause);
  }
};
