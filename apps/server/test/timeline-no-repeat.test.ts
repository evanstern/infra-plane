// The e2e's "no repeat" walk (e2e/timeline.spec.ts), in memory: a reboot plan and apply, a written
// digest, then every page of GET /api/timeline. No event id and no (time, summary) row repeats.
import { timelinePageSchema } from "@infra-plane/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
let cookie: string;
let csrf: string;

beforeAll(async () => {
  h = await startHarness();
  const r = await signIn(h, "operator@example.internal");
  if (!r.cookie) throw new Error("no session cookie");
  cookie = r.cookie;
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
});
afterAll(async () => {
  await h.close();
});

const api = (method: string, path: string, body?: unknown) =>
  h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${cookie}`,
      origin: ORIGIN,
      "x-csrf-token": csrf,
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const enc = encodeURIComponent;

const allEvents = async (limit: number) => {
  const events: { id: string; at: string; summary: string; kind: string; link: string | null }[] =
    [];
  let cursor: string | null = null;
  for (let i = 0; i < 200; i++) {
    const q = new URLSearchParams({ limit: String(limit) });
    if (cursor) q.set("cursor", cursor);
    const res = await api("GET", `/api/timeline?${q.toString()}`);
    expect(res.status).toBe(200);
    const page = timelinePageSchema.parse(await res.json());
    events.push(...page.events);
    cursor = page.nextCursor;
    if (!cursor) break;
  }
  return events;
};

describe("timeline paging after a reboot and a digest", () => {
  it("never repeats an event, and a written digest is one row", async () => {
    const planned = await api("POST", "/api/plans", { action: "vm.reboot", vmid: 9001 });
    expect(planned.status).toBe(201);
    const p = (await planned.json()) as { id: string; version: number };
    expect(
      (await api("POST", `/api/plans/${enc(p.id)}/approve`, { planVersion: p.version })).status,
    ).toBe(200);
    expect((await api("POST", `/api/plans/${enc(p.id)}/apply`, {})).status).toBe(200);

    const written = await api("POST", "/api/agents/reports", {});
    expect(written.status).toBe(201);
    const report = (await written.json()) as { id: string };

    for (const limit of [2, 100]) {
      const events = await allEvents(limit);
      const ids = events.map((e) => e.id);
      expect(new Set(ids).size, `repeated id at limit ${limit}`).toBe(ids.length);
      const keys = events.map((e) => `${e.at}|${e.summary}|${e.link}`);
      expect(new Set(keys).size, `repeated row at limit ${limit}`).toBe(keys.length);
    }

    const events = await allEvents(100);
    const reportRows = events.filter((e) => e.link?.endsWith(enc(report.id)));
    expect(reportRows).toHaveLength(1);
    expect(reportRows[0]?.kind).toBe("report.written");
    expect(
      events.filter((e) => e.link === `/plans/${p.id}` || e.link === `/plans/${enc(p.id)}`),
    ).toHaveLength(3);
  });
});
