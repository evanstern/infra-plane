// Spec 075 T009: list_image_updates, image_open_bump_pr (confirm card, operator-only, bump edit),
// the image.update Inbox kind, the image-updates.read job kind and the Timeline event.
import { diffPayloadSchema } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createAuditService } from "../src/app/audit-service.js";
import { imageUpdate } from "../src/app/inbox/kinds/image-update.js";
import { planPending } from "../src/app/inbox/kinds/plan-pending.js";
import { createInboxService } from "../src/app/inbox/service.js";
import { operationRegistry } from "../src/app/operations/index.js";
import { invokeOperation } from "../src/app/operations/invoke.js";
import {
  DEFAULT_AGENT_TOOL_SET,
  INVESTIGATOR_TOOL_SET,
  OPERATOR_ONLY_OPERATIONS,
  portFeatures,
  resolveToolSet,
} from "../src/app/operations/tool-sets.js";
import type { OperationServices } from "../src/app/operations/types.js";
import type { JobContext } from "../src/app/scheduler/jobs.js";
import { createTimelineService } from "../src/app/timeline.js";
import type { AuditEntry } from "../src/domain/audit.js";
import {
  createImageUpdatesEventSource,
  createImageUpdatesReadJob,
  createImageUpdatesService,
  type ImageUpdatesService,
  type SourceFinding,
} from "../src/index.js";
import type { DesiredStatePort } from "../src/ports/desired-state.js";
import { PortError } from "../src/ports/errors.js";
import { agent, operator } from "./support/harness.js";
import { ago, backupState, ctxOf, HOUR, NOW, pendingPlan } from "./support/inbox-fixtures.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubForge } from "./support/stub-knowledge.js";

const IMAGE = "registry.example.internal/shop/web";
const COMPOSE = `services:\n  web:\n    image: ${IMAGE}:4.2.0\n    restart: always\n`;
const ID = `${IMAGE}@5.0.0`;

const finding = (over: Partial<SourceFinding> = {}): SourceFinding => ({
  image: IMAGE,
  current: "4.2.0",
  candidate: "5.0.0",
  updateType: "major",
  uses: [{ host: "node-a", stack: "shop", unit: "web", file: "shop/compose.yaml", line: 3 }],
  notes: { text: "Breaking: v1 removed.", url: "https://notes.example.internal/web/5.0.0" },
  proposal: null,
  ...over,
});

const desired = (content = COMPOSE): DesiredStatePort => ({
  describe: () => ({ id: "iac", adapter: "fake", role: "declared", units: true }),
  list: async () => ({ stacks: [], issues: [] }),
  revision: async () => ({ revision: "rev1", kind: "git", history: true }),
  files: async () => [{ path: "shop/compose.yaml", content }],
});

interface Opts {
  findings?: SourceFinding[];
  bump?: boolean;
  content?: string;
  forgeFiles?: Record<string, string>;
  forge?: boolean;
}

const setup = async (o: Opts = {}) => {
  const store = createMiniStore();
  const clock = () => NOW;
  const source = {
    describe: () => ({ id: "reg", adapter: "registry", proposes: false }),
    listFindings: async () => ({
      findings: o.findings ?? [finding()],
      notChecked: [],
      notComparable: 0,
    }),
  };
  const imageUpdates = createImageUpdatesService({
    store,
    clock,
    sources: [
      {
        port: source,
        ...(o.bump === false
          ? {}
          : {
              bump: { repo: "owner/repo", base: "main", pathPrefix: "stacks/" },
              desiredState: desired(o.content),
            }),
      },
    ],
  });
  await imageUpdates.read();
  const forge = createStubForge({
    "owner/repo@main:stacks/shop/compose.yaml": COMPOSE,
    ...(o.forgeFiles ?? {}),
  });
  const inbox = createInboxService({
    hypervisorLabel: "Test hypervisor",
    store,
    clock,
    backups: { state: () => backupState([]), refreshNow: async () => undefined },
    inventory: { snapshot: () => ({ nodes: [], vms: [], confirmedAt: ago(HOUR), stale: false }) },
    imageUpdates,
  });
  const services = {
    store,
    audit: createAuditService(store, clock),
    clock,
    inbox,
    imageUpdates,
    ...(o.forge === false ? {} : { forgeChange: { port: forge, repos: ["owner/repo"] } }),
  } as unknown as OperationServices;
  const call = (id: string, input: unknown, actor = operator) =>
    invokeOperation(operationRegistry, id, input, { services, actor, surface: "ui" });
  const op = (id: string) => {
    const x = operationRegistry.get(id);
    if (!x) throw new Error(id);
    return x;
  };
  return {
    call,
    op,
    forge,
    imageUpdates,
    inbox,
    services,
    store,
    ctx: { services, actor: operator },
  };
};

describe("registration", () => {
  it("list_image_updates is a read operation in the default and investigator sets, bump is operator-only", () => {
    expect(operationRegistry.get("list_image_updates")?.effect).toBe("read");
    expect(operationRegistry.get("list_image_updates")?.requires).toEqual({
      port: "imageUpdates",
      feature: "configured",
    });
    expect(DEFAULT_AGENT_TOOL_SET.operations).toContain("list_image_updates");
    expect(INVESTIGATOR_TOOL_SET.operations).toContain("list_image_updates");
    expect(OPERATOR_ONLY_OPERATIONS).toContain("image_open_bump_pr");
    expect(DEFAULT_AGENT_TOOL_SET.operations).not.toContain("image_open_bump_pr");
    expect(INVESTIGATOR_TOOL_SET.operations).not.toContain("image_open_bump_pr");
    const bump = operationRegistry.get("image_open_bump_pr");
    expect(bump?.effect).toBe("record");
    expect(bump?.preview).toBeTypeOf("function");
    expect(bump?.inverse).toBeUndefined();
  });

  it("is offered only when image updates are configured", () => {
    const hv = { capabilities: () => ({ taskLog: true }) } as never;
    const ids = (f: ReturnType<typeof portFeatures>) =>
      resolveToolSet(operationRegistry, DEFAULT_AGENT_TOOL_SET, f).map((o) => o.id);
    expect(ids(portFeatures({ hypervisor: hv }))).not.toContain("list_image_updates");
    expect(ids(portFeatures({ hypervisor: hv, imageUpdates: {} as never }))).toContain(
      "list_image_updates",
    );
  });
});

describe("list_image_updates", () => {
  it("returns an untrusted envelope with findings, sources and the last read, and narrows by type and stack", async () => {
    const t = await setup({
      findings: [
        finding(),
        finding({
          image: "registry.example.internal/x/y",
          candidate: "1.1",
          updateType: "minor",
          uses: [],
        }),
      ],
    });
    const r = await t.call("list_image_updates", {}, agent);
    if (r.kind !== "ok") throw new Error(JSON.stringify(r));
    const v = r.value as {
      untrusted: boolean;
      content: { findings: { id: string }[]; sources: unknown[] };
    };
    expect(v.untrusted).toBe(true);
    expect(v.content.findings.map((f) => f.id)).toEqual([ID, "registry.example.internal/x/y@1.1"]);
    expect(v.content.sources).toHaveLength(1);
    const minor = await t.call("list_image_updates", { updateType: "minor" }, agent);
    expect(
      (minor as never as { value: { content: { findings: unknown[] } } }).value.content.findings,
    ).toHaveLength(1);
    const stack = await t.call("list_image_updates", { stack: "node-a/shop" }, agent);
    expect(
      (stack as never as { value: { content: { findings: unknown[] } } }).value.content.findings,
    ).toHaveLength(1);
  });

  it("refuses when no image-update source is configured", async () => {
    const t = await setup();
    const bare = { ...t.services, imageUpdates: undefined } as unknown as OperationServices;
    const r = await invokeOperation(
      operationRegistry,
      "list_image_updates",
      {},
      { services: bare, actor: agent, surface: "mcp" },
    );
    expect(r.kind).toBe("refused");
  });
});

describe("image_open_bump_pr", () => {
  it("previews a diff of only the tag line, naming the repo, base and file, and writes nothing", async () => {
    const t = await setup();
    const p = await t.op("image_open_bump_pr").preview?.(t.ctx, { id: ID });
    expect(p?.summary).toContain("owner/repo (main)");
    expect(p?.summary).toContain("4.2.0 to 5.0.0");
    expect(diffPayloadSchema.safeParse(p?.diff).success).toBe(true);
    expect(p?.diff?.lines.map((l) => l.text)).toEqual([
      `- ${`    image: ${IMAGE}:4.2.0`}`,
      `+ ${`    image: ${IMAGE}:5.0.0`}`,
    ]);
    expect(p?.diff?.lines[0]?.key).toBe("stacks/shop/compose.yaml:3");
    expect(p?.records[0]).toMatchObject({ kind: "pull-request", state: "draft" });
    expect(p?.note).toMatch(/close the pull request on the forge/);
    expect(t.forge.opened).toEqual([]);
  });

  it("opens one draft pull request with the edited file, shows it as the proposal and next action", async () => {
    const t = await setup();
    const out = await t.call("image_open_bump_pr", { id: ID });
    if (out.kind !== "ok") throw new Error(JSON.stringify(out));
    expect(out.value).toMatchObject({ repo: "owner/repo", number: 1, recorded: true });
    const [pr] = t.forge.opened;
    expect(pr).toMatchObject({ base: "main", draft: true });
    expect(pr?.branch).toBe("infra-plane/bump-registry-example-internal-shop-web-5.0.0");
    expect(pr?.files).toEqual([
      { path: "stacks/shop/compose.yaml", content: COMPOSE.replace(":4.2.0", ":5.0.0") },
    ]);
    expect(pr?.body).toContain("nothing merges without you");
    expect(pr?.body).not.toContain("Breaking: v1 removed.");
    const f = (await t.imageUpdates.list()).findings[0];
    expect(f?.proposal).toMatchObject({ number: 1, state: "open" });
    expect(f?.canBump).toBe(false);
    const item = (await t.inbox.list()).groups.flatMap((g) => g.items)[0];
    expect(item?.action).toMatchObject({ label: "Review pull request" });
    // A second press is refused: the finding has a proposal now.
    expect(await t.call("image_open_bump_pr", { id: ID })).toMatchObject({
      kind: "refused",
      code: "image.has_proposal",
    });
  });

  it("refuses an agent, an unknown update, a source without bump settings, and no forge", async () => {
    const t = await setup();
    expect(await t.call("image_open_bump_pr", { id: ID }, agent)).toMatchObject({
      kind: "refused",
      code: "forbidden",
    });
    expect(await t.call("image_open_bump_pr", { id: "nope@1" })).toMatchObject({
      kind: "refused",
      code: "image.unknown",
    });
    const plain = await setup({ bump: false });
    expect(await plain.call("image_open_bump_pr", { id: ID })).toMatchObject({
      kind: "refused",
      code: "unsupported",
    });
    const none = await setup({ forge: false });
    expect(await none.call("image_open_bump_pr", { id: ID })).toMatchObject({
      kind: "refused",
      code: "unsupported",
    });
  });

  it("refuses a variable line with image.not_literal and a declared line already at the candidate with image.up_to_date", async () => {
    const v = await setup({ content: `services:\n  web:\n    image: ${IMAGE}:\${TAG}\n` });
    const r = await v.call("image_open_bump_pr", { id: ID });
    expect(r).toMatchObject({ kind: "refused", code: "image.not_literal" });
    expect(JSON.stringify(r)).toContain("shop/compose.yaml:3");
    const done = await setup({ content: COMPOSE.replace(":4.2.0", ":5.0.0") });
    expect(await done.call("image_open_bump_pr", { id: ID })).toMatchObject({
      kind: "refused",
      code: "image.up_to_date",
    });
  });

  it("refuses when the file is not on the base branch (a wrong path prefix)", async () => {
    const t = await setup();
    t.forge.files.clear();
    const err = await t
      .op("image_open_bump_pr")
      .preview?.(t.ctx, { id: ID })
      .catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "not-found" });
  });

  it("names a bump branch that already exists and a token that cannot write", async () => {
    const t = await setup();
    t.forge.openPullRequest = async () => {
      throw new PortError("Exists", "branch taken");
    };
    expect(await t.call("image_open_bump_pr", { id: ID })).toMatchObject({
      kind: "refused",
      code: "precheck-failed",
    });
    t.forge.openPullRequest = async () => {
      throw new PortError("Forbidden", "no");
    };
    const r = await t.call("image_open_bump_pr", { id: ID });
    expect(r).toMatchObject({ kind: "refused", code: "forbidden" });
    expect(JSON.stringify(r)).toContain("owner/repo");
  });

  it("audits the update and the pull request URL", async () => {
    const t = await setup();
    await t.call("image_open_bump_pr", { id: ID });
    const audits = (await t.store.query<AuditEntry>("audit", {}, { limit: 50 })).items;
    const done = audits.find((e) => e.tool === "image_open_bump_pr" && e.outcome === "succeeded");
    expect(done?.target).toMatchObject({ prNumber: 1, prUrl: expect.stringContaining("/pull/1") });
  });
});

describe("image.update Inbox kind", () => {
  it("raises one item per finding, can wait, with the action by proposal", async () => {
    expect(imageUpdate.group).toBe("when-you-can");
    expect(await imageUpdate.collect(ctxOf())).toEqual([]);
    const t = await setup({
      findings: [
        finding(),
        finding({
          image: "registry.example.internal/mirror/caddy",
          candidate: "2.8",
          current: "2.7",
          updateType: "minor",
          uses: [
            { host: "node-a", stack: "proxy", unit: "edge", file: "proxy/compose.yaml", line: 3 },
          ],
          proposal: {
            kind: "pull-request",
            repo: "owner/repo",
            number: 12,
            url: "https://forge.example.internal/owner/repo/pull/12",
            state: "open",
          },
          notes: { text: null, url: null },
        }),
        finding({
          image: "registry.example.internal/lab/z",
          candidate: "1.0.1",
          current: "1.0.0",
          updateType: "patch",
          uses: [],
        }),
      ],
    });
    const items = await imageUpdate.collect(ctxOf({ imageUpdates: await t.imageUpdates.active() }));
    expect(items.map((i) => i.id)).toEqual([
      `image.update:${ID}`,
      "image.update:registry.example.internal/mirror/caddy@2.8",
      "image.update:registry.example.internal/lab/z@1.0.1",
    ]);
    expect(items[0]).toMatchObject({
      kind: "image.update",
      group: "when-you-can",
      title: `${IMAGE} 4.2.0 → 5.0.0`,
      entity: { kind: "stack", id: "node-a/shop" },
      action: { label: "Open bump PR" },
      report: { href: "/updates" },
    });
    expect(items[1]?.action).toEqual({
      label: "Review pull request",
      href: "https://forge.example.internal/owner/repo/pull/12",
    });
    expect(items[2]).toMatchObject({ entity: { kind: "image" }, note: null });
    // Evidence: tags and type, the stack, the raw notes (no model), the link.
    const facts = items[0]?.evidence.map((e) => e.fact) ?? [];
    expect(facts[0]).toContain("4.2.0 to 5.0.0");
    expect(facts.some((f) => f.includes("node-a/shop"))).toBe(true);
    expect(facts.some((f) => f.startsWith("Release notes (cut): Breaking: v1 removed."))).toBe(
      true,
    );
    expect(items[1]?.evidence.some((e) => e.fact.startsWith("No release notes"))).toBe(true);
    // The fingerprint moves when the proposal does.
    const again = await imageUpdate.collect(
      ctxOf({
        imageUpdates: (await t.imageUpdates.active()).map((v) =>
          v.id === ID
            ? {
                ...v,
                proposal: { kind: "pull-request", repo: "o/r", number: 1, url: "u", state: "open" },
              }
            : v,
        ),
      }),
    );
    expect(again[0]?.fingerprint).not.toBe(items[0]?.fingerprint);
  });

  it("marks a summary as the model's, links its notes, and says when it is stale", async () => {
    const t = await setup();
    const [v] = await t.imageUpdates.active();
    const items = await imageUpdate.collect(
      ctxOf({
        imageUpdates: [
          {
            ...(v as NonNullable<typeof v>),
            stale: true,
            summary: {
              text: "Breaking API change.",
              model: "model-example",
              notesHash: "h",
              at: NOW.toISOString(),
            },
          },
        ],
      }),
    );
    expect(
      items[0]?.evidence.some((e) =>
        e.fact.startsWith("Summary by the model (model-example): Breaking API change."),
      ),
    ).toBe(true);
    expect(
      items[0]?.evidence.some((e) => e.fact.includes("https://notes.example.internal/web/5.0.0")),
    ).toBe(true);
    expect(items[0]?.note).toMatch(/last result/);
    expect(items[0]?.evidence[0]?.stale).toBe(true);
  });

  it("is absent from the Inbox when no service is wired, and an item is not a second one when a plan carries it", async () => {
    const t = await setup();
    const plan = pendingPlan("urn:infra-plane:plan:p1");
    const v = (await t.imageUpdates.active())[0];
    const withPlan = await planPending.collect(
      ctxOf({
        pendingPlans: [plan],
        imageUpdatesByPlan: new Map([[plan.id, [v as NonNullable<typeof v>]]]),
      }),
    );
    expect(withPlan[0]?.evidence.some((e) => e.fact.includes(`${IMAGE}: 4.2.0 to 5.0.0`))).toBe(
      true,
    );
    const bare = await planPending.collect(ctxOf({ pendingPlans: [plan] }));
    expect(bare[0]?.evidence.some((e) => e.fact.includes(IMAGE))).toBe(false);
  });

  it("the Inbox service lists the item and drops it from the list once a deploy plan carries it", async () => {
    const t = await setup();
    expect((await t.inbox.list()).groups.flatMap((g) => g.items).map((i) => i.kind)).toContain(
      "image.update",
    );
    const store = createMiniStore();
    const absorbing = createImageUpdatesService({
      store,
      clock: () => NOW,
      sources: [
        {
          port: {
            describe: () => ({ id: "reg", adapter: "fake", proposes: false }),
            listFindings: async () => ({ findings: [finding()], notChecked: [], notComparable: 0 }),
          },
        },
      ],
      absorb: {
        pending: async () => [
          { planId: "urn:infra-plane:plan:p1", host: "node-a", stack: "shop", revision: "rev2" },
        ],
        declaredText: async () => `image: ${IMAGE}:5.0.0`,
      },
    });
    await absorbing.read();
    const inbox = createInboxService({
      hypervisorLabel: "Test hypervisor",
      store,
      clock: () => NOW,
      backups: { state: () => backupState([]), refreshNow: async () => undefined },
      inventory: { snapshot: () => ({ nodes: [], vms: [], confirmedAt: ago(HOUR), stale: false }) },
      imageUpdates: absorbing,
    });
    expect((await inbox.list()).groups.flatMap((g) => g.items).map((i) => i.kind)).not.toContain(
      "image.update",
    );
  });
});

describe("image-updates.read job kind", () => {
  const ctx = (): JobContext => ({
    now: NOW,
    deadline: new Date(NOW.getTime() + 60_000),
    signal: new AbortController().signal,
    clock: () => NOW,
    sources: [],
  });

  it("is a read job whose run reports the sources and the updates found", async () => {
    const t = await setup();
    const job = createImageUpdatesReadJob(t.imageUpdates);
    expect(job.id).toBe("image-updates.read");
    expect(job.effect).toBe("read");
    expect(job.input.safeParse({ extra: 1 }).success).toBe(false);
    const r = await job.run(ctx(), {});
    expect(r).toMatchObject({ outcome: "succeeded", summary: "1 source read, 1 update available" });
    expect(r.rows).toMatchObject([{ source: "reg", state: "ok", findings: 1 }]);
  });

  it("fails the run when every source failed", async () => {
    const svc: Pick<ImageUpdatesService, "read"> = {
      read: async () => ({
        id: "c",
        at: NOW.toISOString(),
        durationMs: 1,
        findingIds: [],
        sources: [
          {
            id: "reg",
            adapter: "registry",
            state: "failed",
            error: "unreachable",
            findings: 0,
            notChecked: [],
            notComparable: 0,
            stale: true,
          },
        ],
      }),
    };
    const r = await createImageUpdatesReadJob(svc).run(ctx(), {});
    expect(r).toMatchObject({
      outcome: "failed",
      summary: "1 source read, 0 updates available, 1 failed",
    });
  });
});

describe("Timeline", () => {
  it("lists image.bump-opened with the actor, the stack and a link to the pull request", async () => {
    const t = await setup();
    await t.call("image_open_bump_pr", { id: ID });
    const timeline = createTimelineService({
      sources: [createImageUpdatesEventSource(t.imageUpdates)],
    });
    const page = await timeline.list({ kind: "image.bump-opened" });
    expect(page.events).toHaveLength(1);
    expect(page.events[0]).toMatchObject({
      kind: "image.bump-opened",
      actor: { kind: "operator" },
      entity: "stack:node-a/shop",
      outcome: "ok",
      link: expect.stringContaining("/pull/1"),
      source: "image-updates",
    });
    expect(page.events[0]?.summary).toContain(`${IMAGE} 5.0.0`);
    const other = await timeline.list({ kind: "plan.proposed" });
    expect(other.events).toEqual([]);
  });
});
