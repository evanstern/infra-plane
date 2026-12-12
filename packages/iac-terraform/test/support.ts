import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** The directory holding the fake `terraform` and `tofu` executables. */
export const BIN_DIR = fileURLToPath(new URL("./fixtures/bin", import.meta.url));

/** A value built at run time, so no secret-shaped literal sits in the source. */
export const SECRET = ["placeholder", "pw", "1"].join("-");

export const future = (ms = 30_000): Date => new Date(Date.now() + ms);

/** The environment the runner reads from: the fake binaries first on PATH, and the secret. */
export const envSource = (extra: Record<string, string> = {}): Record<string, string> => ({
  PATH: `${BIN_DIR}:${process.env.PATH ?? "/usr/bin:/bin"}`,
  FAKE_SECRET: SECRET,
  NOT_ALLOWED: "visible-if-leaked",
  ...extra,
});

export interface Roots {
  readonly dir: string;
  /** A workspace directory whose fake binary behaves as `mode` says. */
  root(name: string, mode: string): Promise<string>;
  cleanup(): Promise<void>;
}

export const makeRoots = async (): Promise<Roots> => {
  const dir = await mkdtemp(join(tmpdir(), "iac-terraform-"));
  return {
    dir,
    async root(name, mode) {
      const p = join(dir, name);
      await mkdir(p, { recursive: true });
      await writeFile(join(p, "fake-mode"), mode);
      return p;
    },
    cleanup: () => rm(dir, { recursive: true, force: true }),
  };
};
