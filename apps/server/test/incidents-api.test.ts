// Spec 066 T001: /api/incidents over HTTP. Operator session and CSRF only; an unknown incident is
// 404 incident.not_found, an unknown source 404 incident.source_not_found, a bad body is 400, and
// every write is audited.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
let cookie = "";
let csrf = "";

const call = (method: string, path: string, json?: unknown, session = true) =>
  h.app.request(path, {
    method,
    headers: {
      ...(session ? { cookie: `ip_session=${cookie}`, "x-csrf-token": csrf } : {}),
      origin: ORIGIN,
      ...(json !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
  });

const MISSING = "0197a000-0000-7000-8000-000000000000";

beforeAll(async () => {
  h = await startHarness();
  cookie = (await signIn(h, "operator@example.internal")).cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
});
afterAll(async () => {
  await h.close();
});

describe("/api/incidents", () => {
  it("needs a session", async () => {
    const res = await call("GET", `/api/incidents/${MISSING}`, undefined, false);
    expect(res.status).toBe(401);
  });

  it("answers an unknown incident with 404 incident.not_found", async () => {
    const res = await call("GET", `/api/incidents/${MISSING}`);
    expect(res.status).toBe(404);
    expect(JSON.stringify(await res.json())).toContain("incident.not_found");
  });

  it("answers an unknown postmortem with 404", async () => {
    const res = await call("GET", `/api/incidents/${MISSING}/postmortem`);
    expect(res.status).toBe(404);
  });

  it("refuses a declare from an unknown source, and a malformed body", async () => {
    const unknown = await call("POST", "/api/incidents", {
      title: "Storage pool down",
      severity: "critical",
      from: "alert.group:nope",
    });
    expect(unknown.status).toBe(404);
    expect(JSON.stringify(await unknown.json())).toContain("incident.source_not_found");
    const bad = await call("POST", "/api/incidents", { title: "", severity: "critical" });
    expect(bad.status).toBe(400);
  });

  it("answers writes on an unknown incident with 404 and audits the attempt", async () => {
    const before = (await h.audits()).length;
    const res = await call("POST", `/api/incidents/${MISSING}/acknowledge`, {});
    expect(res.status).toBe(404);
    expect((await h.audits()).length).toBeGreaterThan(before);
  });
});
