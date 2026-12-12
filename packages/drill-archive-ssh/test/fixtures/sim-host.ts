// A simulated drill host for the SSH adapter's tests (spec 082): it answers the exact commands the
// adapter sends, keeps a tiny file system, and records every command so a test can check the
// sequence (SC-003). It is not a shell: a command it does not know is answered with exit 127, which
// is what a missing program looks like.
import { createHash } from "node:crypto";
import { posix } from "node:path";

export interface SimOptions {
  readonly base: string;
  /** Free space on the base's file system, in KiB. */
  readonly freeKiB?: number;
  /** What the listing command prints (tar -tv or unzip -Z). */
  readonly listing?: string;
  /** Files the unpack creates under the root, by path relative to it. */
  readonly tree?: Readonly<Record<string, string>>;
  /** Symbolic links the unpack creates: relative path to target (absolute or relative). */
  readonly links?: Readonly<Record<string, string>>;
  /** Programs the host lacks: a command starting with one answers 127. */
  readonly missing?: readonly string[];
  /** Flip a byte of every copied archive. */
  readonly corrupt?: boolean;
  /** Fail the copy command. */
  readonly failCopy?: boolean;
  /** A folder in the base with no marker, by name. */
  readonly unmarked?: readonly string[];
}

export interface SimResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly code: number;
}

export interface SimHost {
  readonly commands: string[];
  /** Folder name to its entries; `.infra-plane-drill` is present when marked. */
  readonly folders: Map<string, Map<string, string>>;
  run(command: string, stdin: Buffer): SimResult;
}

const unquote = (s: string): string => s.replace(/^'/, "").replace(/'$/, "").replace(/'\\''/g, "'");
const QUOTED = "'((?:[^']|'\\\\'')*)'";
const q = (re: string): RegExp => new RegExp(re.replaceAll("Q", QUOTED));
const out = (stdout: string, code = 0, stderr = ""): SimResult => ({ stdout, stderr, code });

export const createSimHost = (o: SimOptions): SimHost => {
  const commands: string[] = [];
  const folders = new Map<string, Map<string, string>>();
  for (const name of o.unmarked ?? []) folders.set(name, new Map());
  const links = new Map<string, string>();

  const folderOf = (path: string): { name: string; rest: string } | null => {
    if (!path.startsWith(`${o.base}/`)) return null;
    const [name, ...rest] = path.slice(o.base.length + 1).split("/");
    return name ? { name, rest: rest.join("/") } : null;
  };
  /** Resolves `..` and the unpack's links, as realpath -e does; null when nothing is there. */
  const resolve = (path: string): string | null => {
    let p = posix.normalize(path);
    for (let i = 0; i < 8; i++) {
      const hit = [...links.keys()].find((l) => p === l || p.startsWith(`${l}/`));
      if (!hit) break;
      const target = links.get(hit) as string;
      const abs = target.startsWith("/") ? target : posix.join(posix.dirname(hit), target);
      p = posix.normalize(`${abs}${p.slice(hit.length)}`);
    }
    const f = folderOf(p);
    if (f) {
      const dir = folders.get(f.name);
      if (!dir) return null;
      if (f.rest === "" || f.rest === "root") return p;
      if (!dir.has(f.rest)) return null;
      return p;
    }
    return p.startsWith("/etc/") || p === "/etc" ? p : null;
  };

  const run = (command: string, stdin: Buffer): SimResult => {
    commands.push(command);
    for (const tool of o.missing ?? []) {
      if (command.startsWith(`${tool} `) || command.includes(`exec '${tool}'`)) {
        return out("", 127, `${tool}: not found`);
      }
    }
    let m: RegExpExecArray | null;
    // biome-ignore lint/suspicious/noAssignInExpressions: a chain of command matchers
    if ((m = q("^df -Pk -- Q$").exec(command))) {
      return out(
        `Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/sda1 100000000 1 ${o.freeKiB ?? 99_999_999} 1% /\n`,
      );
    }
    // biome-ignore lint/suspicious/noAssignInExpressions: a chain of command matchers
    if ((m = q("^mkdir -- Q && printf '%s\\\\n' Q > Q && mkdir -- Q$").exec(command))) {
      const f = folderOf(unquote(`'${m[1]}'`));
      if (!f || folders.has(f.name)) return out("", 1, "mkdir: File exists");
      folders.set(
        f.name,
        new Map([
          [".infra-plane-drill", unquote(`'${m[2]}'`)],
          ["root", ""],
        ]),
      );
      return out("");
    }
    // biome-ignore lint/suspicious/noAssignInExpressions: a chain of command matchers
    if ((m = q("^cat > Q$").exec(command))) {
      if (o.failCopy) return out("", 1, "cat: write error");
      const f = folderOf(unquote(`'${m[1]}'`));
      const dir = f && folders.get(f.name);
      if (!f || !dir) return out("", 1, "no such folder");
      const bytes = Buffer.from(stdin);
      if (o.corrupt && bytes.length > 0) bytes[0] = (bytes[0] ?? 0) ^ 0xff;
      dir.set(f.rest, bytes.toString("latin1"));
      return out("");
    }
    // biome-ignore lint/suspicious/noAssignInExpressions: a chain of command matchers
    if ((m = q("^sha256sum -- Q$").exec(command))) {
      const path = unquote(`'${m[1]}'`);
      const real = resolve(path);
      const f = real && folderOf(real);
      const body = f && folders.get(f.name)?.get(f.rest);
      if (body === undefined || body === null || !f) return out("", 1, "No such file");
      return out(
        `${createHash("sha256").update(Buffer.from(body, "latin1")).digest("hex")}  ${path}\n`,
      );
    }
    if (/^(tar|unzip) /.test(command) && /-t|-Z/.test(command)) return out(o.listing ?? "");
    if (/^(tar|unzip) /.test(command)) {
      const root = /'((?:[^']|'\\'')*)'(?: -d '((?:[^']|'\\'')*)')?$/.exec(command);
      const rootPath = command.includes(" -d ")
        ? unquote(`'${root?.[2] ?? ""}'`)
        : unquote(command.match(/-C '((?:[^']|'\\'')*)'/)?.[0]?.slice(3) ?? "''");
      const f = folderOf(rootPath);
      const dir = f && folders.get(f.name);
      if (!dir) return out("", 2, "no root");
      for (const [rel, body] of Object.entries(o.tree ?? {})) dir.set(`root/${rel}`, body);
      for (const [rel, target] of Object.entries(o.links ?? {})) {
        links.set(`${rootPath}/${rel}`, target);
        dir.set(`root/${rel}`, "");
      }
      return out("");
    }
    // biome-ignore lint/suspicious/noAssignInExpressions: a chain of command matchers
    if ((m = q("^realpath -e -- Q$").exec(command))) {
      const real = resolve(unquote(`'${m[1]}'`));
      return real ? out(`${real}\n`) : out("", 1, "No such file or directory");
    }
    // biome-ignore lint/suspicious/noAssignInExpressions: a chain of command matchers
    if ((m = q("^realpath -- Q$").exec(command))) return out(`${unquote(`'${m[1]}'`)}\n`);
    // biome-ignore lint/suspicious/noAssignInExpressions: a chain of command matchers
    if ((m = q("^test -f Q$").exec(command))) {
      const path = unquote(`'${m[1]}'`);
      const f = folderOf(path);
      return folders.get(f?.name ?? "")?.has(f?.rest ?? "") && f?.rest !== "root"
        ? out("")
        : out("", 1);
    }
    // biome-ignore lint/suspicious/noAssignInExpressions: a chain of command matchers
    if ((m = q("^cd Q && exec (.*)$").exec(command))) {
      const argv = [...(m[2] ?? "").matchAll(new RegExp(QUOTED, "g"))].map((a) =>
        unquote(`'${a[1]}'`),
      );
      const prog = argv[0] ?? "";
      if (prog === "false") return out("", 1);
      if (prog === "ls") return out("db.sqlite\n");
      if (prog === "echo") return out(`${argv.slice(1).join(" ")}\n`);
      return out("", 127, `${prog}: not found`);
    }
    if (command.startsWith("if [ ! -e ")) {
      const path = unquote(`'${/-e '((?:[^']|'\\'')*)'/.exec(command)?.[1] ?? ""}'`);
      const f = folderOf(path);
      if (!f || f.rest !== "") return out("", 1, "refused");
      const dir = folders.get(f.name);
      if (!dir) return out("gone\n");
      if (!dir.has(".infra-plane-drill")) return out("unmarked\n");
      folders.delete(f.name);
      return out("removed\n");
    }
    if (command.startsWith("for d in ")) {
      const names = [...folders.entries()]
        .filter(([n, d]) => n.startsWith("drill-") && d.has(".infra-plane-drill"))
        .map(([n]) => n);
      return out(names.map((n) => `${n}\n`).join(""));
    }
    return out("", 127, "command not found");
  };
  return { commands, folders, run };
};
