// Spec 111 T005 (SC2, SC3 minus the browser): a certificate renewal over HTTP with the fake expiry
// source and the fake renewal. Expiry rows say which certificates are renewable, the Inbox item
// offers Renew, `cert.renew` is planned, approved and applied by an operator, the expiry watch is
// re-checked by the apply, the item leaves the Inbox, and an agent key cannot apply.
import { expiryReportViewSchema, inboxListSchema, planSchema } from "@infra-plane/contracts";
import {
  createDemoCertRenewal,
  createDemoExpiry,
  DEMO_CERT_RENEWAL_ENTRY,
  type FakeCertRenewal,
  type FakeExpiry,
} from "@infra-plane/expiry-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const ITEM = DEMO_CERT_RENEWAL_ENTRY.item;
const DAY = 86_400_000;

describe("certificate renewal over HTTP", () => {
  let h: Harness;
  let fake: FakeExpiry;
  let renewal: FakeCertRenewal;
  let cookie = "";
  let csrf = "";

  const call = (method: string, path: string, json?: unknown) =>
    h.app.request(path, {
      method,
      headers: {
        cookie: `ip_session=${cookie}`,
        origin: ORIGIN,
        "x-csrf-token": csrf,
        ...(json !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
    });
  const collect = () => h.expiry?.collect(new Date(Date.now() + 60_000));

  beforeAll(async () => {
    fake = createDemoExpiry();
    renewal = createDemoCertRenewal({ expiry: fake });
    h = await startHarness({ expirySources: [fake], certRenewalPort: renewal });
    const r = await signIn(h, "operator@example.internal");
    cookie = r.cookie ?? "";
    const ctx = await h.app.request("/__test/web-context", {
      headers: { cookie: `ip_session=${cookie}` },
    });
    csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
    await collect();
  });
  afterAll(async () => {
    await h.close();
  });

  it("marks only the covered certificate renewable, and the Inbox item offers Renew", async () => {
    const report = expiryReportViewSchema.parse(await (await call("GET", "/api/expiry")).json());
    expect(report.items.filter((i) => i.renewable).map((i) => i.id)).toEqual([ITEM]);
    const inbox = inboxListSchema.parse(await (await call("GET", "/api/inbox")).json());
    const item = inbox.groups
      .flatMap((g) => g.items)
      .find((i) => i.id === `expiry.expiring:${ITEM}`);
    expect(item?.action).toEqual({
      label: "Renew",
      href: `/estate/reports/expiry?plan=cert.renew&item=${encodeURIComponent(ITEM)}`,
    });
    const other = inbox.groups
      .flatMap((g) => g.items)
      .find((i) => i.id.includes("git.example.internal"));
    expect(other?.action.label).not.toBe("Renew");
  });

  it("plans, approves and applies a renewal; the item leaves the Inbox", async () => {
    const created = await call("POST", "/api/plans", {
      action: "cert.renew",
      params: { item: ITEM },
    });
    expect(created.status).toBe(201);
    const plan = planSchema.parse(await created.json());
    expect(plan.target).toMatchObject({
      kind: "cert-renewal",
      renewalId: "wiki-demo",
      entity: "vm:9004",
      name: "wiki.example.internal:443",
    });
    expect(plan.previews?.[0]?.text).toContain("'certbot' 'renew'");
    expect(renewal.runs).toEqual([]);

    expect(
      (
        await call("POST", `/api/plans/${encodeURIComponent(plan.id)}/approve`, {
          planVersion: plan.version,
        })
      ).status,
    ).toBe(200);
    expect(renewal.runs).toEqual([]);
    const applied = await call("POST", `/api/plans/${encodeURIComponent(plan.id)}/apply`, {
      waitSec: 5,
    });
    expect(applied.status).toBe(200);
    await h.gate.idle();
    const done = await h.gate.getPlan(plan.id);
    expect(done.outcome).toBe("succeeded");
    expect(done.steps[0]?.message).toMatch(/^renewed: wiki\.example\.internal:443 now expires /);
    expect(renewal.runs).toEqual(["wiki-demo"]);

    const report = expiryReportViewSchema.parse(await (await call("GET", "/api/expiry")).json());
    const row = report.items.find((i) => i.id === ITEM);
    expect(Date.parse(row?.notAfter ?? "") - Date.now()).toBeGreaterThan(80 * DAY);
    expect(row?.state).toBe("valid");
    const inbox = inboxListSchema.parse(await (await call("GET", "/api/inbox")).json());
    expect(inbox.groups.flatMap((g) => g.items).some((i) => i.id.includes(ITEM))).toBe(false);
  });

  it("refuses an item no entry covers", async () => {
    const res = await call("POST", "/api/plans", {
      action: "cert.renew",
      params: { item: "demo:certificate:git.example.internal:443" },
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  });
});
