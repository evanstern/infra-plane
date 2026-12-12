// Spec 075 T001: the image-updates contract: findings, views, API and the deployment file, plus
// the four `image.*` error codes.
import { describe, expect, it } from "vitest";
import {
  ERROR_CODES,
  IMAGE_UPDATE_TYPES,
  imageUpdateFindingSchema,
  imageUpdatesFileSchema,
  imageUpdatesResponseSchema,
  imageUpdateViewSchema,
  statusOf,
} from "../src/index.js";

const finding = {
  id: "registry.example.internal/team/web@1.3.0",
  sourceIds: ["registry"],
  image: "registry.example.internal/team/web",
  current: "1.2.0",
  candidate: "1.3.0",
  updateType: "minor",
  uses: [{ host: "node-a", stack: "web", unit: "web", file: "web/compose.yaml", line: 4 }],
  notes: { text: null, url: null },
  proposal: null,
  firstSeen: "2026-12-12T10:00:00.000Z",
  lastSeen: "2026-12-12T10:00:00.000Z",
};

describe("finding", () => {
  it("round-trips and names the five update types", () => {
    expect(IMAGE_UPDATE_TYPES).toEqual(["major", "minor", "patch", "digest", "other"]);
    expect(imageUpdateFindingSchema.parse(finding)).toEqual(finding);
  });

  it("refuses an unknown update type, an unknown key and a proposal that is not a pull request", () => {
    const bad = (v: unknown) => expect(imageUpdateFindingSchema.safeParse(v).success).toBe(false);
    bad({ ...finding, updateType: "huge" });
    bad({ ...finding, surprise: 1 });
    bad({
      ...finding,
      proposal: { kind: "branch", repo: "owner/repo", number: 1, url: "x", state: "open" },
    });
  });

  it("accepts a pull-request proposal", () => {
    const f = imageUpdateFindingSchema.parse({
      ...finding,
      proposal: {
        kind: "pull-request",
        repo: "owner/repo",
        number: 7,
        url: "https://forge.example.internal/owner/repo/pull/7",
        state: "open",
      },
    });
    expect(f.proposal?.number).toBe(7);
  });
});

describe("view and response", () => {
  it("a view adds the summary and stale flag; a response lists sources and the last check", () => {
    const view = imageUpdateViewSchema.parse({
      ...finding,
      summary: {
        text: "Fixes a crash.",
        model: "model-example",
        notesHash: "abc",
        at: "2026-12-12T10:01:00.000Z",
      },
      stale: false,
      needsCare: false,
      canBump: true,
      absorbedBy: null,
    });
    expect(view.summary?.model).toBe("model-example");
    const res = imageUpdatesResponseSchema.parse({
      findings: [view],
      sources: [
        {
          id: "registry",
          adapter: "registry",
          state: "ok",
          error: null,
          findings: 1,
          notChecked: [{ image: "registry.example.internal/team/db", reason: "rate-limited" }],
          notComparable: 2,
          stale: false,
        },
      ],
      lastCheck: { id: "c1", at: "2026-12-12T10:00:00.000Z" },
    });
    expect(res.sources[0]?.notComparable).toBe(2);
  });
});

describe("deployment file", () => {
  it("fills defaults for each adapter", () => {
    const f = imageUpdatesFileSchema.parse({
      sources: [
        { id: "bot", adapter: "renovate-pr", repos: ["owner/repo"], desiredState: "iac" },
        {
          id: "reg",
          adapter: "registry",
          desiredState: "iac",
          registries: [{ host: "registry.example.internal", usernameEnv: "REG_USER" }],
          bump: { repo: "owner/repo" },
        },
        { id: "demo", adapter: "fake" },
      ],
    });
    const [bot, reg, demo] = f.sources;
    expect(bot).toMatchObject({
      query: "is:pr is:open label:renovate",
      bot: "renovate",
      ignore: [],
      ignoreStacks: [],
      majors: "include",
      prerelease: false,
    });
    expect(reg).toMatchObject({
      budget: 60,
      releaseNotes: [],
      bump: { base: "main", pathPrefix: "" },
    });
    expect(demo?.adapter).toBe("fake");
  });

  it("refuses an unknown key, a duplicate id, a bad adapter, a missing repo and a bad env name", () => {
    const bad = (v: unknown) => expect(imageUpdatesFileSchema.safeParse(v).success).toBe(false);
    bad({ sources: [{ id: "a", adapter: "fake", surprise: 1 }] });
    bad({
      sources: [
        { id: "a", adapter: "fake" },
        { id: "a", adapter: "fake" },
      ],
    });
    bad({ sources: [{ id: "a", adapter: "nope" }] });
    bad({ sources: [{ id: "a", adapter: "renovate-pr", desiredState: "iac" }] });
    bad({
      sources: [{ id: "a", adapter: "renovate-pr", repos: ["no-slash"], desiredState: "iac" }],
    });
    bad({
      sources: [
        {
          id: "a",
          adapter: "registry",
          desiredState: "iac",
          registries: [{ host: "r.example.internal", passwordEnv: "not an env name" }],
        },
      ],
    });
    bad({ sources: [{ id: "a", adapter: "fake", majors: "sometimes" }] });
    bad({ other: [] });
  });
});

describe("error codes", () => {
  it("registers the four image codes", () => {
    expect(statusOf("image.up_to_date")).toBe(409);
    expect(statusOf("image.not_literal")).toBe(422);
    expect(statusOf("image.has_proposal")).toBe(409);
    expect(statusOf("image.unknown")).toBe(404);
    for (const c of [
      "image.up_to_date",
      "image.not_literal",
      "image.has_proposal",
      "image.unknown",
    ]) {
      expect(c in ERROR_CODES).toBe(true);
    }
  });
});
