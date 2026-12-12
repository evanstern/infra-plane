import { describe, expect, it } from "vitest";
import {
  createStackRefsSource,
  type DeclaredSecretRef,
  type DesiredStatePort,
  PortError,
} from "../src/index.js";
import { secretSourceContract } from "./contract/index.js";

const ref = (
  name: string,
  via: DeclaredSecretRef["via"] = "env",
  inlineValue = false,
  from: string | null = null,
): DeclaredSecretRef => ({ name, via, inlineValue, from });

const desired = (id: string, refs: DeclaredSecretRef[], fail = false): DesiredStatePort => ({
  describe: () => ({ id, adapter: "fake", role: "declared", units: true }),
  async list() {
    if (fail) throw new PortError("Unreachable", "cannot read");
    return {
      stacks: [
        {
          sourceId: id,
          host: "docker-example-01",
          stack: "shop",
          file: "shop/compose.yaml",
          units: [
            { name: "web", image: null, file: "shop/compose.yaml", line: 1, secretRefs: refs },
          ],
        },
      ],
      issues: [],
    };
  },
  async revision() {
    throw new PortError("Unsupported", "no files");
  },
  async files() {
    throw new PortError("Unsupported", "no files");
  },
});

const future = () => new Date(Date.now() + 5000);

describe("stack-refs", () => {
  it("keeps env keys matching the patterns, env files and compose secrets; flags inline values", async () => {
    const src = createStackRefsSource({
      id: "refs",
      desired: [
        desired("repo", [
          ref("DB_PASSWORD", "env", true),
          ref("LOG_LEVEL"),
          ref("./app.env", "env-file"),
          ref("db_pw", "compose-secret"),
        ]),
      ],
    });
    const { references, secrets } = await src.list(future());
    expect(secrets).toEqual([]);
    expect(references.map((r) => [r.name, r.via, r.inlineValue])).toEqual([
      ["DB_PASSWORD", "env", true],
      ["./app.env", "env-file", false],
      ["db_pw", "compose-secret", false],
    ]);
  });

  it("keeps mounts only under the configured secret paths", async () => {
    const mounts = [
      ref("/run/secrets/db", "mount", false, "/srv/secrets/db"),
      ref("/data", "mount", false, "/srv/data"),
    ];
    const none = createStackRefsSource({ id: "refs", desired: [desired("repo", mounts)] });
    expect((await none.list(future())).references).toEqual([]);
    const some = createStackRefsSource({
      id: "refs",
      desired: [desired("repo", mounts)],
      secretPaths: ["/srv/secrets"],
    });
    expect((await some.list(future())).references.map((r) => r.name)).toEqual(["/run/secrets/db"]);
  });

  it("honours configured key patterns and de-duplicates across sources", async () => {
    const src = createStackRefsSource({
      id: "refs",
      desired: [desired("a", [ref("SMTP_PASS")]), desired("b", [ref("SMTP_PASS")])],
      keyPatterns: ["*_PASS"],
    });
    expect((await src.list(future())).references).toHaveLength(1);
  });

  it("reports an unreadable source as an issue and throws only when none can be read", async () => {
    const half = createStackRefsSource({
      id: "refs",
      desired: [desired("a", [ref("A_TOKEN")]), desired("b", [], true)],
    });
    const out = await half.list(future());
    expect(out.references).toHaveLength(1);
    expect(out.issues.map((i) => i.code)).toEqual(["unreadable"]);
    const all = createStackRefsSource({ id: "refs", desired: [desired("b", [], true)] });
    await expect(all.list(future())).rejects.toMatchObject({ code: "Unreachable" });
  });
});

secretSourceContract("stack-refs", async () => ({
  source: createStackRefsSource({
    id: "refs",
    desired: [desired("repo", [ref("DB_PASSWORD", "env", true)])],
  }),
  fixtures: { reference: { stack: "shop", name: "DB_PASSWORD", inline: true } },
  unreachable: () => createStackRefsSource({ id: "refs", desired: [desired("repo", [], true)] }),
  cleanup: async () => {},
}));
