// Spec 075 T007: the image-updates service: merge across sources, records, stale handling,
// resolution, deploy-plan absorption and the check ring.
import { describe, expect, it } from "vitest";
import {
  createImageUpdatesService,
  ImageRateLimitedError,
  type ImageSourceResult,
  type ImageUpdateSourcePort,
  isGateError,
  notesHashOf,
  PortError,
  type SourceFinding,
} from "../src/index.js";
import { createMiniStore } from "./support/mini-store.js";

const finding = (over: Partial<SourceFinding> = {}): SourceFinding => ({
  image: "registry.example.internal/shop/web",
  current: "4.2.0",
  candidate: "5.0.0",
  updateType: "major",
  uses: [{ host: "node-a", stack: "shop", unit: "web", file: "shop/compose.yaml", line: 3 }],
  notes: { text: "Breaking: v1 API removed.", url: "https://notes.example.internal/web/5.0.0" },
  proposal: null,
  ...over,
});

const pr = (state: "open" | "merged" | "closed" = "open", n = 12) => ({
  kind: "pull-request" as const,
  repo: "owner/repo",
  number: n,
  url: `https://forge.example.internal/owner/repo/pull/${n}`,
  state,
});

interface Stub extends ImageUpdateSourcePort {
  findings: SourceFinding[];
  fail: Error | null;
  notChecked: { image: string; reason: string }[];
}

const stub = (id: string, findings: SourceFinding[] = [], adapter = "fake"): Stub => {
  const s: Stub = {
    findings,
    fail: null,
    notChecked: [],
    describe: () => ({ id, adapter, proposes: true }),
    async listFindings(): Promise<ImageSourceResult> {
      if (s.fail) throw s.fail;
      return { findings: s.findings, notChecked: s.notChecked, notComparable: 2 };
    },
  };
  return s;
};

const T0 = new Date("2026-12-12T10:00:00.000Z");
const clock = () => {
  let t = T0.getTime();
  return {
    now: () => new Date(t),
    advance: (ms: number) => {
      t += ms;
    },
  };
};

describe("read", () => {
  it("stores one finding per image and candidate, naming both sources that report it", async () => {
    const a = stub("reg", [finding({ updateType: "major" })]);
    const b = stub("bot", [finding({ proposal: pr() })]);
    const svc = createImageUpdatesService({
      store: createMiniStore(),
      clock: () => T0,
      sources: [{ port: a }, { port: b }],
    });
    const check = await svc.read();
    expect(check.findingIds).toEqual(["registry.example.internal/shop/web@5.0.0"]);
    expect(check.sources.map((s) => [s.id, s.state, s.findings, s.notComparable])).toEqual([
      ["reg", "ok", 1, 2],
      ["bot", "ok", 1, 2],
    ]);
    const list = await svc.list();
    expect(list.findings).toHaveLength(1);
    expect(list.findings[0]).toMatchObject({
      sourceIds: ["bot", "reg"],
      proposal: { number: 12, state: "open" },
      stale: false,
      absorbedBy: null,
      firstSeen: T0.toISOString(),
    });
    expect(list.lastCheck).toEqual({ id: check.id, at: T0.toISOString() });
  });

  it("applies each source's ignore, ignoreStacks and majors settings", async () => {
    const s = stub("reg", [
      finding(),
      finding({
        image: "registry.example.internal/mirror/caddy",
        candidate: "2.8",
        updateType: "minor",
      }),
      finding({
        image: "registry.example.internal/lab/x",
        candidate: "1.1",
        updateType: "minor",
        uses: [{ host: "node-b", stack: "lab", unit: "x", file: "lab/compose.yaml", line: 2 }],
      }),
    ]);
    const svc = createImageUpdatesService({
      store: createMiniStore(),
      clock: () => T0,
      sources: [
        { port: s, filter: { ignore: ["*/mirror/*"], ignoreStacks: ["lab"], majors: "exclude" } },
      ],
    });
    await svc.read();
    expect((await svc.list()).findings).toEqual([]);
  });

  it("keeps firstSeen and moves lastSeen on a later read", async () => {
    const c = clock();
    const s = stub("reg", [finding()]);
    const svc = createImageUpdatesService({
      store: createMiniStore(),
      clock: c.now,
      sources: [{ port: s }],
    });
    await svc.read();
    c.advance(3_600_000);
    await svc.read();
    const f = (await svc.list()).findings[0];
    expect(f?.firstSeen).toBe(T0.toISOString());
    expect(f?.lastSeen).toBe(new Date(T0.getTime() + 3_600_000).toISOString());
  });

  it("resolves a finding the source no longer reports", async () => {
    const s = stub("reg", [finding()]);
    const svc = createImageUpdatesService({
      store: createMiniStore(),
      clock: () => T0,
      sources: [{ port: s }],
    });
    await svc.read();
    s.findings = [];
    await svc.read();
    expect((await svc.list()).findings).toEqual([]);
    // It comes back when it is reported again, with its first sighting kept.
    s.findings = [finding()];
    await svc.read();
    expect((await svc.list()).findings).toHaveLength(1);
  });

  it("resolves a finding whose proposal pull request merged or closed", async () => {
    const s = stub("bot", [
      finding({ proposal: pr("open", 1) }),
      finding({
        image: "registry.example.internal/x/y",
        candidate: "1.1",
        updateType: "minor",
        proposal: pr("open", 2),
      }),
    ]);
    const svc = createImageUpdatesService({
      store: createMiniStore(),
      clock: () => T0,
      sources: [{ port: s }],
    });
    await svc.read();
    expect((await svc.list()).findings).toHaveLength(2);
    s.findings = [
      finding({ proposal: pr("merged", 1) }),
      finding({
        image: "registry.example.internal/x/y",
        candidate: "1.1",
        updateType: "minor",
        proposal: pr("closed", 2),
      }),
    ];
    await svc.read();
    expect((await svc.list()).findings).toEqual([]);
  });

  it("names a failing source by one word, keeps its findings marked stale, and does not stop the others", async () => {
    const a = stub("reg", [finding()]);
    const b = stub("bot", [
      finding({ image: "registry.example.internal/x/y", candidate: "1.1", updateType: "minor" }),
    ]);
    const svc = createImageUpdatesService({
      store: createMiniStore(),
      clock: () => T0,
      sources: [{ port: a }, { port: b }],
    });
    await svc.read();
    a.fail = new ImageRateLimitedError("slow down, token=abc12345");
    const check = await svc.read();
    expect(check.sources[0]).toMatchObject({
      id: "reg",
      state: "failed",
      error: "rate-limited",
      stale: true,
      findings: 1,
    });
    expect(JSON.stringify(check)).not.toContain("abc12345");
    const list = await svc.list();
    expect(list.findings.map((f) => [f.image.split("/").pop(), f.stale])).toEqual([
      ["web", true],
      ["y", false],
    ]);
    expect(list.sources[0]?.state).toBe("failed");
    // The source recovers: no longer stale.
    a.fail = null;
    await svc.read();
    expect((await svc.list()).findings.every((f) => !f.stale)).toBe(true);
  });

  it.each([
    [new PortError("Forbidden", "no"), "forbidden"],
    [new PortError("Unreachable", "down"), "unreachable"],
    [new Error("boom"), "error"],
  ])("maps %s to the word %s", async (err, word) => {
    const a = stub("reg");
    a.fail = err;
    const svc = createImageUpdatesService({
      store: createMiniStore(),
      clock: () => T0,
      sources: [{ port: a }],
    });
    expect((await svc.read()).sources[0]?.error).toBe(word);
  });

  it("carries a source's not-checked images into the check", async () => {
    const a = stub("reg");
    a.notChecked = [{ image: "registry.example.internal/x/y", reason: "rate-limited" }];
    const svc = createImageUpdatesService({
      store: createMiniStore(),
      clock: () => T0,
      sources: [{ port: a }],
    });
    expect((await svc.read()).sources[0]?.notChecked).toEqual(a.notChecked);
  });

  it("keeps a ring of sixty reads, newest first", async () => {
    const c = clock();
    const svc = createImageUpdatesService({
      store: createMiniStore(),
      clock: c.now,
      sources: [{ port: stub("reg") }],
    });
    for (let i = 0; i < 65; i++) {
      c.advance(1000);
      await svc.read();
    }
    const checks = await svc.checks(100);
    expect(checks).toHaveLength(60);
    expect(checks[0]?.id).toBe("image-check:65");
    expect(checks[59]?.id).toBe("image-check:6");
    expect(Date.parse(checks[0]?.at ?? "")).toBeGreaterThan(Date.parse(checks[1]?.at ?? ""));
  });

  it("runs one read at a time", async () => {
    const s = stub("reg", [finding()]);
    const svc = createImageUpdatesService({
      store: createMiniStore(),
      clock: () => T0,
      sources: [{ port: s }],
    });
    const [a, b] = await Promise.all([svc.read(), svc.read()]);
    expect(a.id).toBe(b.id);
  });

  it("stores no note text beyond the cap and redacts secrets in it", async () => {
    const secret = ["pass", "word"].join("");
    const s = stub("reg", [
      finding({ notes: { text: `${secret}=hunter2 ${"x".repeat(20_000)}`, url: null } }),
    ]);
    const svc = createImageUpdatesService({
      store: createMiniStore(),
      clock: () => T0,
      sources: [{ port: s }],
    });
    await svc.read();
    const text = (await svc.list()).findings[0]?.notes.text ?? "";
    expect(text.length).toBeLessThanOrEqual(12_000);
    expect(text).not.toContain("hunter2");
  });
});

describe("deploy-plan absorption (R4)", () => {
  const absorbing = (declared: string) => ({
    pending: async () => [
      { planId: "urn:plan:1", host: "node-a", stack: "shop", revision: "rev2" },
    ],
    declaredText: async () => declared,
  });

  it("moves a finding onto the pending plan whose revision declares the candidate", async () => {
    const s = stub("reg", [finding()]);
    const svc = createImageUpdatesService({
      store: createMiniStore(),
      clock: () => T0,
      sources: [{ port: s }],
      absorb: absorbing("services:\n  web:\n    image: registry.example.internal/shop/web:5.0.0\n"),
    });
    await svc.read();
    expect(await svc.active()).toEqual([]);
    expect((await svc.list()).findings[0]?.absorbedBy).toEqual({
      planId: "urn:plan:1",
      stack: "node-a/shop",
    });
    const map = await svc.absorbedBy();
    expect(map.get("urn:plan:1")?.map((v) => v.candidate)).toEqual(["5.0.0"]);
  });

  it("does not absorb when the plan's revision declares another tag or a longer one", async () => {
    const s = stub("reg", [finding()]);
    for (const declared of [
      "image: registry.example.internal/shop/web:4.2.0",
      "image: registry.example.internal/shop/web:5.0.0-rc1",
      "image: registry.example.internal/shop/web:5.0.01",
    ]) {
      const svc = createImageUpdatesService({
        store: createMiniStore(),
        clock: () => T0,
        sources: [{ port: s }],
        absorb: absorbing(declared),
      });
      await svc.read();
      expect(await svc.active()).toHaveLength(1);
    }
  });

  it("leaves the finding in the Inbox when the plans cannot be read", async () => {
    const svc = createImageUpdatesService({
      store: createMiniStore(),
      clock: () => T0,
      sources: [{ port: stub("reg", [finding()]) }],
      absorb: {
        pending: async () => {
          throw new Error("down");
        },
        declaredText: async () => "",
      },
    });
    await svc.read();
    expect(await svc.active()).toHaveLength(1);
  });
});

describe("bump bookkeeping", () => {
  const bumpable = () => {
    const s = stub("reg", [finding()], "registry");
    return createImageUpdatesService({
      store: createMiniStore(),
      clock: () => T0,
      sources: [
        {
          port: s,
          bump: { repo: "owner/repo", base: "main", pathPrefix: "" },
          desiredState: {} as never,
        },
      ],
    });
  };

  it("hands out the bump settings of a finding with no proposal", async () => {
    const svc = bumpable();
    await svc.read();
    const ctx = await svc.bumpContext("registry.example.internal/shop/web@5.0.0");
    expect(ctx.sourceId).toBe("reg");
    expect(ctx.bump.repo).toBe("owner/repo");
  });

  it("refuses an unknown finding, one with a proposal, and a source with no bump settings", async () => {
    const svc = bumpable();
    await svc.read();
    const code = async (id: string, s = svc) =>
      s.bumpContext(id).then(
        () => "ok",
        (e: unknown) => (isGateError(e) ? e.code : "other"),
      );
    expect(await code("nope@1")).toBe("image.unknown");
    await svc.recordBump("registry.example.internal/shop/web@5.0.0", {
      proposal: pr("open", 7),
      branch: "infra-plane/bump-x",
      actor: { kind: "operator", sub: "op-1" } as never,
    });
    expect(await code("registry.example.internal/shop/web@5.0.0")).toBe("image.has_proposal");
    const plain = createImageUpdatesService({
      store: createMiniStore(),
      clock: () => T0,
      sources: [{ port: stub("reg", [finding()]) }],
    });
    await plain.read();
    expect(await code("registry.example.internal/shop/web@5.0.0", plain)).toBe("unsupported");
  });

  it("shows the bump pull request as the proposal and lists it for the Timeline", async () => {
    const svc = bumpable();
    await svc.read();
    await svc.recordBump("registry.example.internal/shop/web@5.0.0", {
      proposal: pr("open", 7),
      branch: "infra-plane/bump-x",
      actor: { kind: "operator", sub: "op-1" } as never,
    });
    expect((await svc.list()).findings[0]?.proposal).toMatchObject({ number: 7 });
    const bumps = await svc.bumps();
    expect(bumps).toHaveLength(1);
    expect(bumps[0]).toMatchObject({
      candidate: "5.0.0",
      branch: "infra-plane/bump-x",
      proposal: { number: 7 },
    });
    // The proposal survives the next read.
    await svc.read();
    expect((await svc.list()).findings[0]?.proposal?.number).toBe(7);
  });

  it("ends the finding when the bump pull request merged", async () => {
    const s = stub("reg", [finding()], "registry");
    const state: { v: "open" | "merged" } = { v: "open" };
    const svc = createImageUpdatesService({
      store: createMiniStore(),
      clock: () => T0,
      sources: [
        {
          port: s,
          bump: { repo: "owner/repo", base: "main", pathPrefix: "" },
          desiredState: {} as never,
        },
      ],
      forge: { getPullRequest: async () => ({ state: state.v }) as never },
    });
    await svc.read();
    await svc.recordBump("registry.example.internal/shop/web@5.0.0", {
      proposal: pr("open", 7),
      branch: "b",
      actor: { kind: "operator", sub: "op-1" } as never,
    });
    await svc.read();
    expect(await svc.active()).toHaveLength(1);
    state.v = "merged";
    await svc.read();
    expect(await svc.active()).toEqual([]);
  });
});

describe("summaries", () => {
  it("asks the summarizer once per finding and again only when the notes change", async () => {
    const s = stub("reg", [finding()]);
    let calls = 0;
    const svc = createImageUpdatesService({
      store: createMiniStore(),
      clock: () => T0,
      sources: [{ port: s }],
      summarizer: {
        async summarize(f) {
          calls++;
          return {
            text: "A summary.",
            model: "model-example",
            notesHash: notesHashOf(f.notes.text ?? ""),
            at: T0.toISOString(),
          };
        },
      },
    });
    await svc.read();
    expect(calls).toBe(1);
    await svc.read();
    expect(calls).toBe(1);
    s.findings = [finding({ notes: { text: "Different notes.", url: null } })];
    await svc.read();
    expect(calls).toBe(2);
    expect((await svc.list()).findings[0]?.summary?.text).toBe("A summary.");
  });

  it("a summarizer that throws leaves the finding without a summary and the read intact", async () => {
    const svc = createImageUpdatesService({
      store: createMiniStore(),
      clock: () => T0,
      sources: [{ port: stub("reg", [finding()]) }],
      summarizer: {
        summarize: async () => {
          throw new Error("model down");
        },
      },
    });
    const check = await svc.read();
    expect(check.sources[0]?.state).toBe("ok");
    expect((await svc.list()).findings[0]?.summary).toBeNull();
  });
});
