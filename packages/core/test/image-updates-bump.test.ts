// Spec 075 T009: the bump edit (R6): the tag changes on the declared lines only, nothing else.
import { describe, expect, it } from "vitest";
import { bumpBranchOf, computeBump, type StackFile, type StackRef } from "../src/index.js";

const IMAGE = "registry.example.internal/shop/web";
const COMPOSE = [
  "services:",
  "  web:",
  `    image: ${IMAGE}:4.2.0`,
  "    ports:",
  '      - "8080:80"',
  "  worker:",
  "    image: registry.example.internal/shop/worker:4.2.0",
  "",
].join("\n");

const use = (
  over: Partial<{ unit: string; stack: string; file: string; line: number | null }> = {},
) => ({
  host: "node-a",
  stack: "shop",
  unit: "web",
  file: "shop/compose.yaml",
  line: 3 as number | null,
  ...over,
});

const filesOf =
  (byFile: Record<string, string>) =>
  async (_ref: StackRef): Promise<readonly StackFile[]> =>
    Object.entries(byFile).map(([path, content]) => ({ path, content }));

const input = (over: Partial<Parameters<typeof computeBump>[0]> = {}) => ({
  image: IMAGE,
  current: "4.2.0",
  candidate: "5.0.0",
  uses: [use()],
  files: filesOf({ "shop/compose.yaml": COMPOSE }),
  pathPrefix: "",
  ...over,
});

describe("computeBump", () => {
  it("changes only the tag on the declared line", async () => {
    const r = await computeBump(input());
    expect(r.edits).toHaveLength(1);
    expect(r.edits[0]?.after).toBe(COMPOSE.replace(`${IMAGE}:4.2.0`, `${IMAGE}:5.0.0`));
    expect(r.edits[0]?.lines).toEqual([3]);
    expect(r.edits[0]?.repoPath).toBe("shop/compose.yaml");
    expect(r.droppedDigest).toBe(false);
  });

  it("finds the line by scanning when the source gave none, and edits each line that uses the image", async () => {
    const twice = COMPOSE.replace("  worker:", "  web2:").replace(
      "registry.example.internal/shop/worker:4.2.0",
      `${IMAGE}:4.2.0`,
    );
    const r = await computeBump(
      input({ uses: [use({ line: null })], files: filesOf({ "shop/compose.yaml": twice }) }),
    );
    expect(r.edits[0]?.lines).toEqual([3, 7]);
    expect(r.edits[0]?.after.match(/5\.0\.0/g)).toHaveLength(2);
  });

  it("falls back to scanning when the declared line no longer holds the image", async () => {
    const moved = `# a comment\n${COMPOSE}`;
    const r = await computeBump(input({ files: filesOf({ "shop/compose.yaml": moved }) }));
    expect(r.edits[0]?.lines).toEqual([4]);
  });

  it("keeps quotes, comments and indentation, and drops a digest, saying so", async () => {
    const text = `services:\n  web:\n    image: "${IMAGE}:4.2.0@sha256:${"a".repeat(64)}" # pinned\n`;
    const r = await computeBump(input({ files: filesOf({ "shop/compose.yaml": text }) }));
    expect(r.edits[0]?.after).toBe(`services:\n  web:\n    image: "${IMAGE}:5.0.0" # pinned\n`);
    expect(r.droppedDigest).toBe(true);
  });

  it("handles a quadlet Image= line and a Dockerfile FROM line", async () => {
    const q = await computeBump(
      input({
        uses: [use({ file: "web.container", line: 2 })],
        files: filesOf({ "web.container": `[Container]\nImage=${IMAGE}:4.2.0\n` }),
      }),
    );
    expect(q.edits[0]?.after).toBe(`[Container]\nImage=${IMAGE}:5.0.0\n`);
    const d = await computeBump(
      input({
        uses: [use({ file: "Dockerfile", line: 1 })],
        files: filesOf({ Dockerfile: `FROM ${IMAGE}:4.2.0 AS base\nRUN true\n` }),
      }),
    );
    expect(d.edits[0]?.after).toBe(`FROM ${IMAGE}:5.0.0 AS base\nRUN true\n`);
  });

  it("maps the source path to the repository path with the prefix", async () => {
    const r = await computeBump(input({ pathPrefix: "stacks/" }));
    expect(r.edits[0]?.repoPath).toBe("stacks/shop/compose.yaml");
    expect((await computeBump(input({ pathPrefix: "/stacks" }))).edits[0]?.repoPath).toBe(
      "stacks/shop/compose.yaml",
    );
  });

  it("refuses a line written with a variable, naming it", async () => {
    for (const line of [
      `    image: ${IMAGE}:\${TAG}`,
      `    image: ${IMAGE}:{{ tag }}`,
      `    image: ${IMAGE}:$TAG`,
    ]) {
      const err = await computeBump(
        input({ files: filesOf({ "shop/compose.yaml": `services:\n  web:\n${line}\n` }) }),
      ).catch((e: unknown) => e);
      expect(err).toMatchObject({ code: "image.not_literal" });
      expect((err as Error).message).toContain("shop/compose.yaml:3");
    }
  });

  it("refuses when every declared line already uses the candidate", async () => {
    const done = COMPOSE.replace(`${IMAGE}:4.2.0`, `${IMAGE}:5.0.0`);
    await expect(
      computeBump(input({ files: filesOf({ "shop/compose.yaml": done }) })),
    ).rejects.toMatchObject({ code: "image.up_to_date" });
  });

  it("refuses when no declared line names the image, and when the file is not there", async () => {
    await expect(
      computeBump(input({ files: filesOf({ "shop/compose.yaml": "services: {}\n" }) })),
    ).rejects.toMatchObject({ code: "image.unknown" });
    await expect(computeBump(input({ files: filesOf({}) }))).rejects.toMatchObject({
      code: "image.unknown",
    });
  });

  it("leaves a line with another tag of the same image alone", async () => {
    const mixed = `${COMPOSE}  old:\n    image: ${IMAGE}:3.0.0\n`;
    const r = await computeBump(input({ files: filesOf({ "shop/compose.yaml": mixed }) }));
    expect(r.edits[0]?.after).toContain(`${IMAGE}:3.0.0`);
  });

  it("edits several stacks and files, one edit per file", async () => {
    const b = `services:\n  api:\n    image: ${IMAGE}:4.2.0\n`;
    const r = await computeBump(
      input({
        uses: [use(), use({ unit: "api", stack: "lab", file: "lab/compose.yaml", line: 3 })],
        files: async (ref) =>
          ref.stack === "shop"
            ? [{ path: "shop/compose.yaml", content: COMPOSE }]
            : [{ path: "lab/compose.yaml", content: b }],
      }),
    );
    expect(r.edits.map((e) => e.path)).toEqual(["lab/compose.yaml", "shop/compose.yaml"]);
  });
});

describe("bumpBranchOf", () => {
  it("is one branch per finding, readable and safe", () => {
    expect(bumpBranchOf(IMAGE, "5.0.0")).toBe(
      "infra-plane/bump-registry-example-internal-shop-web-5.0.0",
    );
    expect(bumpBranchOf("Registry.Example.Internal:5000/Team/X", "v1.2_3")).toBe(
      "infra-plane/bump-registry-example-internal-5000-team-x-v1.2-3",
    );
    expect(bumpBranchOf("a/b", "1.0.0")).toBe(bumpBranchOf("a/b", "1.0.0"));
  });
});
