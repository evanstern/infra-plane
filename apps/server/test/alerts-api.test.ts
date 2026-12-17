// Spec 059 T016: the intake and heartbeat endpoints (bearer token, size and rate limits, audited),
// the operator reads and the operator-only test send, and the 404 of an absent feature.
import { createGenericFormat } from "@infra-plane/alerts-intake";
import {
  createAlertService,
  createDetectorService,
  createHistoryRouter,
  type MetricsHistoryPort,
} from "@infra-plane/core";
import { createFakeNotifier, type FakeNotifier } from "@infra-plane/notifier-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const TOKEN = "sender-token-example-1";

/** Three weeks of a flat hourly series for the VM a learned detector watches (spec 130). */
const flatHistory: MetricsHistoryPort = {
  name: "history-example",
  kind: "fake",
  covers: (key) => key === "vm:9002",
  series: async (_key, _signal, from, to) => {
    const out = [];
    const end = Math.floor(Date.now() / 3_600_000) * 3_600_000;
    for (
      let t = Math.max(from.getTime(), end - 21 * 86_400_000);
      t < to.getTime();
      t += 3_600_000
    ) {
      out.push({ hour: new Date(t), value: 20 });
    }
    return out;
  },
};
const alert = (over: Record<string, unknown> = {}) => ({
  alerts: [
    {
      id: "a1",
      status: "firing",
      severity: "critical",
      name: "disk full",
      entity: "vm:9002",
      ...over,
    },
  ],
});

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
const session = (op: Operator) => ({
  cookie: `ip_session=${op.cookie}`,
  origin: ORIGIN,
  "x-csrf-token": op.csrf,
});

describe("alert routes with alerts configured", () => {
  let h: Harness;
  let op: Operator;
  let notifier: FakeNotifier;

  beforeAll(async () => {
    notifier = createFakeNotifier({ name: "phone" });
    h = await startHarness({
      alerts: ({ store, clock }) => {
        const detectors = createDetectorService({
          store,
          clock,
          detectors: [
            { name: "cron-sync", kind: "heartbeat", every: "1h", token: "uptime" },
            { name: "no-token", kind: "heartbeat", every: "1h" },
            {
              name: "learned-vm",
              kind: "learned",
              entity: "vm:9002",
              signal: "cpu",
              weeks: 4,
              dropPct: 25,
              sustain: "2h",
              minHistory: "14d",
              floorPct: 0.5,
              push: false,
            },
          ],
          history: { router: createHistoryRouter({ instances: [flatHistory], clock }) },
        });
        const alerts = createAlertService({
          store,
          clock,
          senders: [
            { name: "uptime", format: createGenericFormat(), token: TOKEN, staleAfterMs: null },
          ],
          notifiers: [{ port: notifier, linkBase: "http://localhost:8080" }],
          routes: [
            {
              name: "default",
              match: {},
              notifiers: ["phone"],
              sendResolved: false,
              repeatAfterMs: null,
            },
          ],
          detectors,
        });
        return { alerts, detectors };
      },
    });
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });

  const post = (path: string, body: unknown, token: string | null = TOKEN) =>
    h.app.request(path, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  const lastAudit = async (tool: string) =>
    (await h.audits()).filter((a) => a.tool === tool).at(-1);

  it("accepts a firing alert with the sender's token, outside the session, and audits it", async () => {
    const res = await post("/api/alerts/intake/uptime", alert());
    expect(res.status).toBe(202);
    const body = (await res.json()) as { accepted: { fingerprint: string; groupId: string }[] };
    expect(body.accepted).toHaveLength(1);
    expect(body.accepted[0]?.groupId).not.toBe("");
    const a = await lastAudit("alerts.intake");
    expect(a?.outcome).toBe("succeeded");
    expect(a?.target).toEqual({ sender: "uptime" });
    // Spec 182: the row names the groups it touched, so a retrospective can follow a resolution.
    expect(a?.args).toEqual({ accepted: 1, groupIds: [body.accepted[0]?.groupId] });
    expect(JSON.stringify(a)).not.toContain(TOKEN);
  });

  it("answers 401 for a wrong or missing token, 404 for an unknown sender", async () => {
    expect((await post("/api/alerts/intake/uptime", alert(), "wrong")).status).toBe(401);
    expect((await post("/api/alerts/intake/uptime", alert(), null)).status).toBe(401);
    expect((await lastAudit("alerts.intake"))?.outcome).toBe("refused");
    expect((await post("/api/alerts/intake/nobody", alert())).status).toBe(404);
  });

  it("answers 400 for a payload that is not the sender's format", async () => {
    const res = await post("/api/alerts/intake/uptime", { alerts: [{ status: "firing" }] });
    expect(res.status).toBe(400);
    const notJson = await post("/api/alerts/intake/uptime", "not json");
    expect(notJson.status).toBe(400);
  });

  it("answers 413 above 256 KB", async () => {
    const big = JSON.stringify(alert({ summary: "x".repeat(300 * 1024) }));
    const res = await post("/api/alerts/intake/uptime", big);
    expect(res.status).toBe(413);
  });

  it("accepts a heartbeat with its sender's token and refuses a bad one", async () => {
    expect((await post("/api/alerts/heartbeats/cron-sync", "")).status).toBe(204);
    expect((await lastAudit("alerts.heartbeat"))?.outcome).toBe("succeeded");
    expect((await post("/api/alerts/heartbeats/cron-sync", "", "wrong")).status).toBe(401);
    expect((await post("/api/alerts/heartbeats/no-token", "")).status).toBe(401);
    expect((await post("/api/alerts/heartbeats/missing", "")).status).toBe(404);
  });

  it("serves the operator reads and audits each", async () => {
    const list = await h.app.request("/api/alerts/groups?state=open", { headers: session(op) });
    expect(list.status).toBe(200);
    const groups = (await list.json()) as { id: string; alerts: unknown[] }[];
    expect(groups.length).toBeGreaterThan(0);
    expect((await lastAudit("alerts.groups"))?.outcome).toBe("succeeded");
    const one = await h.app.request(`/api/alerts/groups/${groups[0]?.id}`, {
      headers: session(op),
    });
    expect(one.status).toBe(200);
    const missing = await h.app.request("/api/alerts/groups/none", { headers: session(op) });
    expect(missing.status).toBe(404);
    const det = await h.app.request("/api/alerts/detectors", { headers: session(op) });
    expect(((await det.json()) as unknown[]).length).toBe(3);
    const settings = await h.app.request("/api/alerts/settings", { headers: session(op) });
    const s = (await settings.json()) as {
      notifiers: { name: string }[];
      senders: { name: string }[];
    };
    expect(s.notifiers[0]?.name).toBe("phone");
    expect(JSON.stringify(s)).not.toContain(TOKEN);
    expect((await lastAudit("alerts.settings"))?.outcome).toBe("succeeded");
  });

  it("serves a learned detector's baseline for its own entity, audited as a read (spec 130)", async () => {
    const ok = await h.app.request("/api/alerts/detectors/learned-vm/baseline?entity=vm:9002", {
      headers: session(op),
    });
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { detector: string; source: string; recent: unknown[] };
    expect(body).toMatchObject({ detector: "learned-vm", source: "history-example" });
    expect(body.recent).toHaveLength(24);
    const audit = await lastAudit("alerts.detector_baseline");
    expect(audit).toMatchObject({ outcome: "succeeded", kind: "read" });
    // Not the detector's entity, not a learned detector, not a detector at all: all 404.
    for (const path of [
      "learned-vm/baseline",
      "learned-vm/baseline?entity=vm:9003",
      "cron-sync/baseline?entity=",
      "ghost/baseline",
    ]) {
      const res = await h.app.request(`/api/alerts/detectors/${path}`, { headers: session(op) });
      expect(res.status, path).toBe(404);
    }
  });

  it("lists the group in the Inbox under Cannot wait", async () => {
    const res = await h.app.request("/api/inbox", { headers: session(op) });
    const list = (await res.json()) as {
      groups: { group: string; items: { id: string; kind: string; pill: unknown }[] }[];
    };
    const cannotWait = list.groups.find((g) => g.group === "cannot-wait");
    const item = cannotWait?.items.find((i) => i.kind === "alert.group");
    expect(item?.pill).toEqual({ family: "Check", state: "down" });
  });

  it("needs a session for the reads and the test send", async () => {
    expect((await h.app.request("/api/alerts/settings")).status).toBe(401);
    expect(
      (await h.app.request("/api/alerts/notifiers/phone/test", { method: "POST" })).status,
    ).toBe(401);
  });

  it("sends a test push, audited as a write", async () => {
    const before = notifier.sent.length;
    const res = await h.app.request("/api/alerts/notifiers/phone/test", {
      method: "POST",
      headers: session(op),
    });
    expect(res.status).toBe(202);
    expect(notifier.sent.length).toBe(before + 1);
    expect((await lastAudit("alerts.test_notifier"))?.target).toEqual({ notifier: "phone" });
    const unknown = await h.app.request("/api/alerts/notifiers/none/test", {
      method: "POST",
      headers: session(op),
    });
    expect(unknown.status).toBe(404);
  });

  it("limits a sender to 60 requests a minute", async () => {
    let limited = 0;
    for (let i = 0; i < 70; i++) {
      const res = await post("/api/alerts/intake/uptime", alert({ id: `r${i}` }));
      if (res.status === 429) limited++;
    }
    expect(limited).toBeGreaterThan(0);
  });
});

describe("alert routes without alerts", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(async () => {
    await h.close();
  });

  it("answers 404 on every route", async () => {
    const op = await operatorOf(h);
    const post = (path: string) =>
      h.app.request(path, { method: "POST", headers: { authorization: `Bearer ${TOKEN}` } });
    expect((await post("/api/alerts/intake/uptime")).status).toBe(404);
    expect((await post("/api/alerts/heartbeats/x")).status).toBe(404);
    for (const path of ["groups", "groups/x", "detectors", "detectors/x/baseline", "settings"]) {
      expect((await h.app.request(`/api/alerts/${path}`, { headers: session(op) })).status).toBe(
        404,
      );
    }
    const test = await h.app.request("/api/alerts/notifiers/phone/test", {
      method: "POST",
      headers: session(op),
    });
    expect(test.status).toBe(404);
  });
});
