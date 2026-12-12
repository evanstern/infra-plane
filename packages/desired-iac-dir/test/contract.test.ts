import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { desiredStateContract } from "@infra-plane/core/test/contract";
import { createIacDirDesiredState } from "../src/index.js";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "fixtures/repo");
const PATTERNS = ["services/{host}/{stack}/compose.yaml"];

desiredStateContract("desired-iac-dir", async () => {
  const dirs: string[] = [];
  return {
    port: createIacDirDesiredState({ id: "repo", root: REPO, patterns: PATTERNS }),
    expected: {
      id: "repo",
      adapter: "iac-dir",
      role: "declared",
      units: true,
      stacks: [
        { host: "docker-example-01", stack: "web" },
        { host: "docker-example-02", stack: "metrics" },
      ],
      withUnits: {
        host: "docker-example-01",
        stack: "web",
        units: [
          { name: "app", image: "example.internal/web:1.0" },
          { name: "db", image: "example.internal/db:16" },
          { name: "worker", image: null },
        ],
      },
    },
    async unreadable() {
      const dir = await mkdtemp(join(tmpdir(), "iac-dir-"));
      dirs.push(dir);
      await cp(REPO, dir, { recursive: true });
      const file = "services/docker-example-01/broken/compose.yaml";
      await mkdir(join(dir, "services/docker-example-01/broken"), { recursive: true });
      await writeFile(join(dir, file), "services:\n  app:\n    image: [unclosed\n");
      return {
        port: createIacDirDesiredState({ id: "repo", root: dir, patterns: PATTERNS }),
        file,
        stack: { host: "docker-example-01", stack: "broken" },
      };
    },
    unreachable: () =>
      createIacDirDesiredState({
        id: "repo",
        root: join(REPO, "does-not-exist"),
        patterns: PATTERNS,
      }),
    async cleanup() {
      await Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true })));
    },
  };
});
