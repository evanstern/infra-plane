// The one execution core of the exec runners (spec 058, R3). A command is an argument vector run
// with `shell: false`: nothing is ever joined into a shell string or interpolated by a shell. The
// child gets only the environment the caller built (an allowlist), runs in its own process group so
// the deadline can kill it and everything it started, and its output is read line by line with each
// line handed to a sink that is awaited in order.
import { spawn } from "node:child_process";

export type Stream = "stdout" | "stderr";

export interface ExecOptions {
  /** `argv[0]` is the program; the rest are its arguments, passed as they are. */
  readonly argv: readonly string[];
  /** The complete environment of the child; nothing is inherited. */
  readonly env: Readonly<Record<string, string>>;
  readonly cwd?: string;
  /** The process group is killed when this passes. */
  readonly deadline: Date;
  /** Called once per output line, in order, and awaited. A throw is ignored. */
  readonly onLine?: (line: string, stream: Stream) => void | Promise<void>;
  /** Longer lines are cut. Default 4000 characters. */
  readonly maxLineChars?: number;
  /** Milliseconds between SIGTERM and SIGKILL at the deadline. Default 2000. */
  readonly killGraceMs?: number;
}

export interface ExecResult {
  /** The exit code; null when the process was killed by a signal or never started. */
  readonly exitCode: number | null;
  readonly signal: string | null;
  /** True when the deadline ended the run. */
  readonly timedOut: boolean;
  /** Why the process could not start (for example the program does not exist); null otherwise. */
  readonly startError: string | null;
}

const DEFAULT_MAX_LINE = 4000;
const DEFAULT_KILL_GRACE_MS = 2000;

/** Splits a byte stream into lines on \n, dropping a trailing \r. */
const lineReader = (
  stream: Stream,
  maxChars: number,
  emit: (line: string, stream: Stream) => void,
) => {
  const decoder = new TextDecoder("utf-8");
  let pending = "";
  const cut = (line: string): string =>
    line.length > maxChars ? `${line.slice(0, maxChars)}…` : line;
  return {
    push(chunk: Uint8Array): void {
      pending += decoder.decode(chunk, { stream: true });
      let i = pending.indexOf("\n");
      while (i >= 0) {
        emit(cut(pending.slice(0, i).replace(/\r$/, "")), stream);
        pending = pending.slice(i + 1);
        i = pending.indexOf("\n");
      }
      // A line with no end in sight is cut and flushed so memory stays bounded.
      if (pending.length > maxChars * 2) {
        emit(cut(pending), stream);
        pending = "";
      }
    },
    flush(): void {
      pending += decoder.decode();
      if (pending !== "") emit(cut(pending.replace(/\r$/, "")), stream);
      pending = "";
    },
  };
};

export const runArgv = (opts: ExecOptions): Promise<ExecResult> =>
  new Promise((resolve) => {
    const [program, ...args] = opts.argv;
    if (program === undefined || program === "") {
      resolve({ exitCode: null, signal: null, timedOut: false, startError: "empty command" });
      return;
    }
    const maxChars = opts.maxLineChars ?? DEFAULT_MAX_LINE;
    let queue: Promise<void> = Promise.resolve();
    const emit = (line: string, stream: Stream): void => {
      const sink = opts.onLine;
      if (!sink) return;
      queue = queue.then(async () => {
        try {
          await sink(line, stream);
        } catch {
          // a failing sink never stops the run
        }
      });
    };

    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(program, args, {
        shell: false,
        env: { ...opts.env },
        ...(opts.cwd === undefined ? {} : { cwd: opts.cwd }),
        stdio: ["ignore", "pipe", "pipe"],
        detached: true,
      });
    } catch (e) {
      resolve({
        exitCode: null,
        signal: null,
        timedOut: false,
        startError: e instanceof Error ? e.message : String(e),
      });
      return;
    }

    let timedOut = false;
    let startError: string | null = null;
    let settled = false;
    const readers = [
      lineReader("stdout", maxChars, emit),
      lineReader("stderr", maxChars, emit),
    ] as const;
    child.stdout?.on("data", (c: Uint8Array) => readers[0].push(c));
    child.stderr?.on("data", (c: Uint8Array) => readers[1].push(c));

    const killGroup = (signal: NodeJS.Signals): void => {
      try {
        if (child.pid !== undefined) process.kill(-child.pid, signal);
      } catch {
        // the group is already gone
      }
    };
    const ms = Math.max(0, opts.deadline.getTime() - Date.now());
    let hardKill: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup("SIGTERM");
      hardKill = setTimeout(() => {
        killGroup("SIGKILL");
        // A grandchild that kept the pipes open must not hold the run forever.
        child.stdout?.destroy();
        child.stderr?.destroy();
      }, opts.killGraceMs ?? DEFAULT_KILL_GRACE_MS);
    }, ms);

    const done = (exitCode: number | null, signal: string | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(hardKill);
      // Whatever the process left in its group goes with it.
      killGroup("SIGKILL");
      readers[0].flush();
      readers[1].flush();
      void queue.then(() => resolve({ exitCode, signal, timedOut, startError }));
    };
    child.on("error", (e: Error) => {
      startError = e.message;
      done(null, null);
    });
    child.on("close", (code, signal) => done(code, signal));
  });

/**
 * The environment of a child: `PATH` from the source (so a bare program name resolves), each name
 * of the allowlist that the source holds, and the fixed `extra` entries. Nothing else is inherited.
 * `secretValues` are the values of the allowlisted names (never `PATH` or `extra`): the runner
 * redacts them from everything it emits.
 */
export const buildEnv = (
  allow: readonly string[],
  extra: Readonly<Record<string, string>>,
  source: Readonly<Record<string, string | undefined>>,
): { env: Record<string, string>; secretValues: string[] } => {
  const env: Record<string, string> = {};
  if (source.PATH !== undefined) env.PATH = source.PATH;
  const secretValues: string[] = [];
  for (const name of allow) {
    const v = source[name];
    if (v === undefined) continue;
    env[name] = v;
    secretValues.push(v);
  }
  for (const [k, v] of Object.entries(extra)) env[k] = v;
  return { env, secretValues };
};

/** One argument as it reads on a plan page: bare when plain, else in single quotes. Display only. */
export const displayArg = (a: string): string =>
  /^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, "'\\''")}'`;

export const displayCommand = (argv: readonly string[]): string => argv.map(displayArg).join(" ");
