import { fileURLToPath } from "node:url";

/** The fake tool and the ssh-like transport: shell scripts that touch no host. */
export const TOOL = fileURLToPath(new URL("./fixtures/bin/tool.sh", import.meta.url));
export const TRANSPORT = fileURLToPath(new URL("./fixtures/bin/ssh-like.sh", import.meta.url));
export const SECRET = "fixture-not-a-secret-1";

export const request = {
  host: "docker-example-01",
  stack: "shop",
  revision: "r2",
  previousRevision: "r1",
  kind: "deploy",
} as const;

export const future = (ms = 30_000): Date => new Date(Date.now() + ms);

/** The environment a runner is given: the tool's mode and a token to be redacted. */
export const envOf = (mode = "ok"): Record<string, string> => ({
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  FAKE_MODE: mode,
  FAKE_TOKEN: SECRET,
  NOT_ALLOWED: "visible-if-leaked",
});
