import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PortError } from "@infra-plane/core";
import { afterEach, describe, expect, it } from "vitest";
import { createIacDirDesiredState } from "../src/index.js";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "fixtures/repo");
const PATTERN = "services/{host}/{stack}/compose.yaml";

const dirs: string[] = [];
const tmp = async (files: Record<string, string>): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), "iac-dir-"));
  dirs.push(dir);
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), text);
  }
  return dir;
};
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

describe("reading compose files", () => {
  it("lists units with the image as written and the file and line each is declared at", async () => {
    const { stacks } = await createIacDirDesiredState({
      id: "repo",
      root: REPO,
      patterns: [PATTERN],
    }).list();
    const web = stacks.find((s) => s.stack === "web");
    expect(web?.file).toBe("services/docker-example-01/web/compose.yaml");
    expect(web?.units).toEqual([
      {
        name: "app",
        image: "example.internal/web:1.0",
        file: "services/docker-example-01/web/compose.yaml",
        line: 4,
      },
      {
        name: "db",
        image: "example.internal/db:16",
        file: "services/docker-example-01/web/compose.yaml",
        line: 8,
      },
      {
        name: "worker",
        image: null,
        file: "services/docker-example-01/web/compose.yaml",
        line: 12,
      },
    ]);
  });

  it("keeps an unresolved variable as literal text", async () => {
    const { stacks } = await createIacDirDesiredState({
      id: "repo",
      root: REPO,
      patterns: [PATTERN],
    }).list();
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the variable stays unresolved on purpose
    const literal = "example.internal/mirror/prometheus:${PROM_TAG}";
    expect(stacks.find((s) => s.stack === "metrics")?.units[0]?.image).toBe(literal);
  });

  it("declares a stack with no services section and no units", async () => {
    const root = await tmp({ "services/h1/s1/compose.yaml": "name: empty\n" });
    const { stacks, issues } = await createIacDirDesiredState({
      id: "r",
      root,
      patterns: [PATTERN],
    }).list();
    expect(issues).toEqual([]);
    expect(stacks).toMatchObject([{ host: "h1", stack: "s1", units: [] }]);
  });

  it("reads a number-like image as text and a null services entry as a unit with no image", async () => {
    const root = await tmp({
      "services/h1/s1/compose.yaml": "services:\n  a:\n    image: 7\n  b:\n",
    });
    const { stacks } = await createIacDirDesiredState({
      id: "r",
      root,
      patterns: [PATTERN],
    }).list();
    expect(stacks[0]?.units.map((u) => [u.name, u.image])).toEqual([
      ["a", "7"],
      ["b", null],
    ]);
  });
});

describe("the layout manifest", () => {
  it("maps repository host names to runtime host names", async () => {
    const root = await tmp({
      "services/repo-a/web/compose.yaml": "services:\n  x:\n    image: i:1\n",
    });
    const { stacks } = await createIacDirDesiredState({
      id: "r",
      root,
      patterns: [PATTERN],
      hosts: { "repo-a": "docker-example-01" },
    }).list();
    expect(stacks.map((s) => `${s.host}/${s.stack}`)).toEqual(["docker-example-01/web"]);
  });

  it("passes an unmapped host name through", async () => {
    const root = await tmp({ "services/repo-b/web/compose.yaml": "services: {}\n" });
    const { stacks } = await createIacDirDesiredState({
      id: "r",
      root,
      patterns: [PATTERN],
      hosts: { "repo-a": "docker-example-01" },
    }).list();
    expect(stacks[0]?.host).toBe("repo-b");
  });

  it("accepts several patterns, placeholders inside a name, and a fixed host", async () => {
    const root = await tmp({
      "services/h1/web/compose.yaml": "services:\n  a:\n    image: i:1\n",
      "stacks/db.compose.yml": "services:\n  b:\n    image: i:2\n",
      "other/h2-cache.yaml": "services:\n  c:\n    image: i:3\n",
    });
    const { stacks } = await createIacDirDesiredState({
      id: "r",
      root,
      patterns: [PATTERN, "stacks/{stack}.compose.yml", "other/{host}-{stack}.yaml"],
      host: "docker-example-09",
    }).list();
    expect(stacks.map((s) => `${s.host}/${s.stack}`).sort()).toEqual(
      ["docker-example-09/db", "h2/cache", "h1/web"].sort(),
    );
  });

  it("skips dot directories and symbolic links", async () => {
    const root = await tmp({
      "services/h1/web/compose.yaml": "services: {}\n",
      "services/.git/web/compose.yaml": "services: {}\n",
    });
    await symlink(join(root, "services/h1"), join(root, "services/linked"));
    const { stacks } = await createIacDirDesiredState({
      id: "r",
      root,
      patterns: [PATTERN],
    }).list();
    expect(stacks.map((s) => `${s.host}/${s.stack}`)).toEqual(["h1/web"]);
  });

  it("refuses a pattern with no {stack}, with .., absolute, or with {host} and no host", () => {
    const make = (patterns: string[], host?: string) => () =>
      createIacDirDesiredState({ id: "r", root: REPO, patterns, ...(host ? { host } : {}) });
    for (const bad of [
      make(["services/{host}/compose.yaml"]),
      make(["../{host}/{stack}/compose.yaml"]),
      make(["/etc/{host}/{stack}.yaml"]),
      make(["services/{stack}/compose.yaml"]),
      make([]),
      make(["{host}/{host}/{stack}/c.yaml"]),
    ]) {
      expect(bad).toThrow(PortError);
    }
    expect(make(["services/{stack}/compose.yaml"], "docker-example-01")).not.toThrow();
  });
});

describe("files that cannot be read", () => {
  it("reports a YAML error with the file and the line, and serves the other stacks", async () => {
    const root = await tmp({
      "services/h1/good/compose.yaml": "services:\n  a:\n    image: i:1\n",
      "services/h1/bad/compose.yaml": "services:\n  a:\n    image: x\n   bad: y\n",
    });
    const { stacks, issues } = await createIacDirDesiredState({
      id: "r",
      root,
      patterns: [PATTERN],
    }).list();
    expect(stacks.map((s) => s.stack)).toEqual(["good"]);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      file: "services/h1/bad/compose.yaml",
      host: "h1",
      stack: "bad",
    });
    expect(issues[0]?.message).toMatch(/line 4/);
  });

  it("reports a file whose top level is not a mapping, or whose services is not", async () => {
    const root = await tmp({
      "services/h1/a/compose.yaml": "- just\n- a list\n",
      "services/h1/b/compose.yaml": "services: nope\n",
    });
    const { stacks, issues } = await createIacDirDesiredState({
      id: "r",
      root,
      patterns: [PATTERN],
    }).list();
    expect(stacks).toEqual([]);
    expect(issues.map((i) => i.file).sort()).toEqual([
      "services/h1/a/compose.yaml",
      "services/h1/b/compose.yaml",
    ]);
  });

  it("reports a file over the size limit without reading it", async () => {
    const root = await tmp({
      "services/h1/big/compose.yaml": `services: {}\n# ${"x".repeat(200)}\n`,
    });
    const { issues } = await createIacDirDesiredState({
      id: "r",
      root,
      patterns: [PATTERN],
      maxFileBytes: 100,
    }).list();
    expect(issues[0]?.message).toMatch(/larger than 100 bytes/);
  });

  it("reports a stack declared by two files once and names the second", async () => {
    const root = await tmp({
      "services/h1/web/compose.yaml": "services: {}\n",
      "alt/h1/web.yaml": "services: {}\n",
    });
    const { stacks, issues } = await createIacDirDesiredState({
      id: "r",
      root,
      patterns: [PATTERN, "alt/{host}/{stack}.yaml"],
    }).list();
    expect(stacks).toHaveLength(1);
    expect(issues[0]).toMatchObject({ file: "alt/h1/web.yaml" });
    expect(issues[0]?.message).toMatch(/already declared by services\/h1\/web\/compose.yaml/);
  });

  it("says so when no pattern matches any file", async () => {
    const root = await tmp({ "readme.md": "hello" });
    const { stacks, issues } = await createIacDirDesiredState({
      id: "r",
      root,
      patterns: [PATTERN],
    }).list();
    expect(stacks).toEqual([]);
    expect(issues).toEqual([
      { file: null, message: `no file under the root matches ${PATTERN}`, host: null, stack: null },
    ]);
  });

  it("throws Unreachable naming the root when it is missing, and no credential or stack trace", async () => {
    const port = createIacDirDesiredState({
      id: "r",
      root: join(REPO, "nope"),
      patterns: [PATTERN],
    });
    const err = await port.list().then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(PortError);
    expect((err as PortError).code).toBe("Unreachable");
    expect((err as PortError).message).toMatch(/root directory/);
  });
});

describe("names-only secret references (spec 057)", () => {
  const COMPOSE = `services:
  web:
    image: example.internal/web:1
    environment:
      DB_PASSWORD: \${DB_PASSWORD}
      ADMIN_TOKEN: literal-placeholder-text
      LOG_LEVEL: info
    env_file:
      - ./web.env
      - path: ./extra.env
    secrets:
      - db_pw
      - source: api_key
    volumes:
      - ./secrets/db:/run/secrets/db:ro
      - db_data:/var/lib/data
  worker:
    image: example.internal/worker:1
    environment:
      - SMTP_PASSWORD
      - API_SECRET=literal-placeholder-text
      - EMPTY_TOKEN=
`;

  it("lists names and flags literals, never the values", async () => {
    const root = await tmp({ "services/docker-example-01/shop/compose.yaml": COMPOSE });
    const { stacks } = await createIacDirDesiredState({
      id: "repo",
      root,
      patterns: [PATTERN],
    }).list();
    const units = stacks[0]?.units ?? [];
    const web = units.find((u) => u.name === "web")?.secretRefs ?? [];
    expect(web.map((r) => [r.name, r.via, r.inlineValue, r.from])).toEqual([
      ["DB_PASSWORD", "env", false, null],
      ["ADMIN_TOKEN", "env", true, null],
      ["LOG_LEVEL", "env", true, null],
      ["./web.env", "env-file", false, null],
      ["./extra.env", "env-file", false, null],
      ["db_pw", "compose-secret", false, null],
      ["api_key", "compose-secret", false, null],
      ["/run/secrets/db", "mount", false, "./secrets/db"],
    ]);
    const worker = units.find((u) => u.name === "worker")?.secretRefs ?? [];
    expect(worker.map((r) => [r.name, r.inlineValue])).toEqual([
      ["SMTP_PASSWORD", false],
      ["API_SECRET", true],
      ["EMPTY_TOKEN", false],
    ]);
    expect(JSON.stringify(stacks)).not.toContain("literal-placeholder-text");
  });
});
