// Spec 123 T004: /api/audit-export (settings) and /api/audit/export (the download) over HTTP, on the
// real Cedar engine, with the fake exporter behind the push. The clock is the harness's injected one.
import { auditExportViewSchema } from "@infra-plane/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
const sessions: Record<string, { cookie: string; csrf: string }> = {};

const open = async (user: string): Promise<void> => {
  const cookie = (await signIn(h, `${user}@example.internal`)).cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  sessions[user] = { cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};

const as = (user: string, method: string, path: string, json?: unknown) => {
  const s = sessions[user];
  return h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${s?.cookie}`,
      origin: ORIGIN,
      "x-csrf-token": s?.csrf ?? "",
      ...(json !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
  });
};

interface Otlp {
  resourceSpans: {
    scopeSpans: {
      spans: {
        name: string;
        traceId: string;
        attributes: { key: string; value: Record<string, string> }[];
      }[];
    }[];
  }[];
}
const spansOf = (b: Otlp) => b.resourceSpans.flatMap((r) => r.scopeSpans.flatMap((s) => s.spans));
const attr = (s: { attributes: { key: string; value: Record<string, string> }[] }, k: string) =>
  s.attributes.find((a) => a.key === k)?.value;

beforeAll(async () => {
  h = await startHarness({ configEnv: { IP_AUTHZ: "cedar" } });
  await open("operator");
  await as("operator", "POST", "/api/authz/bindings", {
    principal: { kind: "user", id: "fake-viewer" },
    role: "viewer",
    scope: "all",
  });
  await as("operator", "POST", "/api/authz/bindings", {
    principal: { kind: "user", id: "fake-media" },
    role: "operator",
    scope: ["node:node-b"],
  });
  await open("viewer");
  await open("media");
});
afterAll(() => h.close());

describe("/api/audit-export (settings)", () => {
  it("is Settings: an owner reaches it, a viewer and a scoped operator do not", async () => {
    expect((await as("operator", "GET", "/api/audit-export")).status).toBe(200);
    for (const user of ["viewer", "media"]) {
      expect((await as(user, "GET", "/api/audit-export")).status, user).toBe(403);
      expect((await as(user, "PUT", "/api/audit-export", { expectedVersion: null })).status).toBe(
        403,
      );
    }
  });

  it("starts off, then takes settings from the app with headers by reference", async () => {
    const off = auditExportViewSchema.parse(
      await (await as("operator", "GET", "/api/audit-export")).json(),
    );
    expect(off).toMatchObject({ status: "off", origin: "none", content: "off" });
    const put = await as("operator", "PUT", "/api/audit-export", {
      expectedVersion: null,
      adapter: "fake",
      headers: [{ name: "Authorization", env: "AUDIT_EXPORT_TOKEN_UNSET", prefix: "Bearer " }],
      settleSec: 0,
    });
    expect(put.status).toBe(200);
    const v = auditExportViewSchema.parse(await put.json());
    expect(v).toMatchObject({ origin: "app", adapter: "fake", recordVersion: 1, status: "idle" });
    expect(v.headers).toEqual([
      { name: "Authorization", reference: "env:AUDIT_EXPORT_TOKEN_UNSET", set: false },
    ]);
  });

  it("refuses a header value, a stale version and an invalid field, each audited", async () => {
    const withValue = await as("operator", "PUT", "/api/audit-export", {
      expectedVersion: 1,
      adapter: "fake",
      headers: [{ name: "Authorization", value: "Bearer shh" }],
    });
    expect(withValue.status).toBe(400);
    const stale = await as("operator", "PUT", "/api/audit-export", {
      expectedVersion: null,
      adapter: "fake",
    });
    expect(stale.status).toBe(409);
    const body = (await stale.json()) as {
      error: { code: string; details?: { current?: unknown } };
    };
    expect(body.error.code).toBe("audit_export.conflict");
    expect(body.error.details?.current).toBeDefined();
    const bad = await as("operator", "PUT", "/api/audit-export", {
      expectedVersion: 1,
      adapter: "fake",
      intervalSec: 1,
    });
    expect(bad.status).toBe(400);
    const log = JSON.stringify(await h.audits());
    expect(log).not.toContain("Bearer shh");
    expect(log).toContain("audit_export.set");
  });

  it("the push sends settled rows through the fake exporter, and the cursor shows in the view", async () => {
    await h.auditExport.service.tick(true); // first run: the cursor starts after the newest row
    await h.audit.record({
      actor: { kind: "system" },
      surface: "system",
      tool: "pushed_row",
      kind: "read",
      outcome: "succeeded",
    });
    h.advance(10 * 60 * 1000);
    const r = await h.auditExport.service.tick(true);
    expect(r.outcome).toBe("pushed");
    expect(JSON.stringify(h.auditExport.fake.spans())).toContain("pushed_row");
    const v = auditExportViewSchema.parse(
      await (await as("operator", "GET", "/api/audit-export")).json(),
    );
    expect(v.status).toBe("ok");
    expect(v.state.cursorSeq).toBeGreaterThan(0);
  });

  it("a reset drops the app's settings", async () => {
    const res = await as("operator", "DELETE", "/api/audit-export", { expectedVersion: 1 });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      removed: { adapter?: string };
      settings: { origin: string };
    };
    expect(body.removed.adapter).toBe("fake");
    expect(body.settings.origin).toBe("none");
  });
});

describe("GET /api/audit/export (the download)", () => {
  it("returns OTLP JSON whose spans name the seq and hash of their rows, and no content", async () => {
    await h.audit.record({
      actor: { kind: "system" },
      surface: "system",
      tool: "download_row",
      kind: "change",
      outcome: "succeeded",
      args: { note: "private-argument" },
    });
    const res = await as("operator", "GET", "/api/audit/export");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(res.headers.get("content-disposition")).toContain("audit-spans.json");
    expect(res.headers.get("x-export-truncated")).toBe("false");
    expect(res.headers.get("x-export-limit")).toBe("10000");
    const text = await res.text();
    expect(text).not.toContain("private-argument");
    const spans = spansOf(JSON.parse(text) as Otlp);
    expect(spans.length).toBeGreaterThan(0);
    const entries = await h.audits();
    const bySeq = new Map(entries.map((e) => [e.seq, e.hash]));
    for (const s of spans) {
      const seq = Number(attr(s, "infra_plane.audit.seq")?.intValue);
      expect(attr(s, "infra_plane.audit.hash")?.stringValue).toBe(bySeq.get(seq));
    }
  });

  it("takes a seq range and says how many rows it returned", async () => {
    const res = await as("operator", "GET", "/api/audit/export?fromSeq=0&toSeq=1");
    expect(res.status).toBe(200);
    expect(res.headers.get("x-export-rows")).toBe("2");
    const bad = await as("operator", "GET", "/api/audit/export?fromSeq=abc");
    expect(bad.status).toBe(400);
  });

  it("is audited as a read, with the row count", async () => {
    await as("operator", "GET", "/api/audit/export?fromSeq=0&toSeq=0");
    const last = (await h.audits()).filter((e) => e.tool === "export_audit_spans").at(-1);
    expect(last).toMatchObject({ kind: "read", outcome: "succeeded" });
    expect(last?.args).toMatchObject({ rows: 1, truncated: false });
  });

  it("has the audit read right: a viewer may export, a scoped operator gets only rows they may read", async () => {
    const viewer = await as("viewer", "GET", "/api/audit/export");
    expect(viewer.status).toBe(200);
    const all = spansOf((await viewer.json()) as Otlp).length;
    expect(all).toBeGreaterThan(0);
    const media = await as("media", "GET", "/api/audit/export");
    expect(media.status).toBe(200);
    // Rows that name no entity are visible to an unscoped reader only.
    expect(spansOf((await media.json()) as Otlp).length).toBeLessThan(all);
  });
});
