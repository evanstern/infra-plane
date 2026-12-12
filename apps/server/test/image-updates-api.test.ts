// Spec 075 T011: image updates over HTTP with the demo fakes (IP_IMAGE_UPDATES=fake): the
// image-updates.read job through a schedule, the Updates list with a model summary, three Inbox
// items, the bump confirm card (diff, operator only, CSRF), the existing confirm flow opening a draft
// pull request on the fake forge, the next action "Review pull request" and the Timeline event.
// No registry, forge or model is contacted.
import {
  confirmationViewSchema,
  imageUpdatesResponseSchema,
  imageUpdateViewSchema,
  inboxListSchema,
  scheduleRunSchema,
  timelinePageSchema,
} from "@infra-plane/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const enc = encodeURIComponent;
const MAJOR = "registry.example.internal/shop/web@5.0.0";
const MINOR = "registry.example.internal/mirror/caddy@2.8";

interface Operator {
  readonly cookie: string;
  readonly csrf: string;
}
const operatorOf = async (h: Harness): Promise<Operator> => {
  const r = await signIn(h, "operator@example.internal");
  const cookie = r.cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  return { cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};
const call = (
  h: Harness,
  op: Operator,
  method: string,
  path: string,
  opts: { json?: unknown; csrf?: boolean } = {},
) =>
  h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${op.cookie}`,
      origin: ORIGIN,
      ...(opts.csrf === false ? {} : { "x-csrf-token": op.csrf }),
      ...(opts.json === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(opts.json === undefined ? {} : { body: JSON.stringify(opts.json) }),
  });

describe("image updates over HTTP with the demo fakes", () => {
  let h: Harness;
  let op: Operator;
  beforeAll(async () => {
    h = await startHarness({
      configEnv: {
        IP_IMAGE_UPDATES: "fake",
        IP_DESIRED_STATE: "fake",
        IP_FAKE_SOURCE: "true",
        IP_LLM_KIND: "fake",
      },
    });
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });

  const lastAudit = async (tool: string) =>
    (await h.audits()).filter((a) => a.tool === tool).at(-1);
  const list = async () =>
    imageUpdatesResponseSchema.parse(await (await call(h, op, "GET", "/api/image-updates")).json());
  const inboxIds = async () =>
    inboxListSchema
      .parse(await (await call(h, op, "GET", "/api/inbox")).json())
      .groups.flatMap((g) => g.items.filter((i) => i.kind === "image.update"));

  it("is empty before the first read", async () => {
    expect((await list()).findings).toEqual([]);
  });

  it("offers the image-updates.read job kind and reads three updates through a schedule", async () => {
    const created = await call(h, op, "POST", "/api/schedules", {
      json: {
        title: "Image updates",
        jobKind: "image-updates.read",
        cadence: { kind: "every", n: 1, unit: "days" },
      },
    });
    expect(created.status).toBe(201);
    const id = ((await created.json()) as { id: string }).id;
    const res = await call(h, op, "POST", `/api/schedules/${enc(id)}/run`);
    expect(res.status).toBe(200);
    scheduleRunSchema.parse(await res.json());
    await h.scheduler.idle();
    const l = await list();
    expect(l.findings.map((f) => f.updateType)).toEqual(["major", "minor", "patch"]);
    expect(l.sources).toMatchObject([{ id: "demo", adapter: "fake", state: "ok", findings: 3 }]);
    expect(l.lastCheck).not.toBeNull();
    expect((await lastAudit("image_updates.list"))?.outcome).toBe("succeeded");
  });

  it("serves a stored model summary with its notes link, and the update with a pull request", async () => {
    const l = await list();
    const major = l.findings.find((f) => f.id === MAJOR);
    expect(major?.summary?.model).toBe("fake");
    expect(major?.summary?.text.split("\n")[0]).toMatch(/^Breaking/);
    expect(major?.notes.url).toBe("https://notes.example.internal/shop/web/releases/5.0.0");
    expect(major?.canBump).toBe(true);
    const minor = l.findings.find((f) => f.id === MINOR);
    expect(minor?.proposal?.number).toBe(12);
    expect(minor?.canBump).toBe(false);
  });

  it("gets one update by its encoded id and answers 404 for an unknown one", async () => {
    const res = await call(h, op, "GET", `/api/image-updates/${enc(MAJOR)}`);
    expect(res.status).toBe(200);
    expect(imageUpdateViewSchema.parse(await res.json()).candidate).toBe("5.0.0");
    expect((await call(h, op, "GET", `/api/image-updates/${enc("nope@1")}`)).status).toBe(404);
  });

  it("lists the reads, newest first", async () => {
    const res = await call(h, op, "GET", "/api/image-update-checks?limit=5");
    const body = (await res.json()) as { checks: { findingIds: string[] }[] };
    expect(body.checks).toHaveLength(1);
    expect(body.checks[0]?.findingIds).toHaveLength(3);
    expect((await call(h, op, "GET", "/api/image-update-checks?limit=0")).status).toBe(400);
  });

  it("raises one Inbox item per update, with the next action by proposal", async () => {
    const items = await inboxIds();
    expect(items.map((i) => i.id).sort()).toEqual(
      [
        `image.update:${MAJOR}`,
        `image.update:${MINOR}`,
        "image.update:registry.example.internal/shop/worker@4.2.1",
      ].sort(),
    );
    const byId = Object.fromEntries(items.map((i) => [i.id, i.action?.label]));
    expect(byId[`image.update:${MAJOR}`]).toBe("Open bump PR");
    expect(byId[`image.update:${MINOR}`]).toBe("Review pull request");
  });

  it("refuses the bump card without a CSRF token", async () => {
    const res = await call(h, op, "POST", `/api/image-updates/${enc(MAJOR)}/bump`, {
      csrf: false,
    });
    expect(res.status).toBe(403);
  });

  it("refuses a bump card for an update that already has a pull request", async () => {
    const res = await call(h, op, "POST", `/api/image-updates/${enc(MINOR)}/bump`);
    expect(res.status).toBe(400);
  });

  it("prepares the confirm card with the diff, then the existing confirm flow opens the draft pull request", async () => {
    const res = await call(h, op, "POST", `/api/image-updates/${enc(MAJOR)}/bump`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { answerId: string; confirmation: unknown };
    const card = confirmationViewSchema.parse(body.confirmation);
    expect(card.state).toBe("pending");
    expect(card.operation).toBe("image_open_bump_pr");
    const diff = JSON.stringify(card.diff);
    expect(diff).toContain("shop/web:5.0.0");
    expect(diff).not.toContain("shop/worker:4.2.1");
    expect((await lastAudit("image_updates.propose_bump"))?.outcome).toBe("succeeded");

    const done = await call(
      h,
      op,
      "POST",
      `/api/qa/answers/${enc(body.answerId)}/confirmations/${enc(card.id)}/confirm`,
      { json: {} },
    );
    expect(done.status).toBe(200);
    const settled = confirmationViewSchema.parse(await done.json());
    expect(settled.state).toBe("confirmed");
    expect(settled.link?.href).toMatch(
      /^https:\/\/forge\.example\.internal\/example\/infra\/pull\/1$/,
    );

    const after = (await list()).findings.find((f) => f.id === MAJOR);
    expect(after?.proposal?.url).toBe(settled.link?.href);
    expect(after?.canBump).toBe(false);
    const item = (await inboxIds()).find((i) => i.id === `image.update:${MAJOR}`);
    expect(item?.action?.label).toBe("Review pull request");
  });

  it("shows image.bump-opened on the Timeline", async () => {
    const res = await call(h, op, "GET", "/api/timeline?kind=image.bump-opened");
    expect(res.status).toBe(200);
    const page = timelinePageSchema.parse(await res.json());
    expect(page.events).toHaveLength(1);
    expect(page.events[0]?.summary).toContain("shop/web");
    expect(page.events[0]?.entity).toBe("stack:docker-example-01/shop");
  });
});
