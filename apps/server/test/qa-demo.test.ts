// The demo model and corpus, run through the real Q&A operation with the fake hypervisor's live
// source. This is quickstart section 1 without a browser: every path the walk shows.
import { type Actor, createQa, type QaEvent } from "@infra-plane/core";
import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { type Env, loadConfig } from "../src/config.js";
import { buildQaPorts } from "../src/qa-wiring.js";

const env: Env = {
  IP_PUBLIC_URL: "http://localhost:8080",
  IP_DATABASE_URL: "postgres://ip:pw@db.example.internal/ip",
  IP_SESSION_SECRET: "s3cr3t-value-that-is-long-enough-123456",
  IP_OIDC_ISSUER: "https://id.example.internal",
  IP_OIDC_CLIENT_ID: "infra-plane",
  IP_OIDC_CLIENT_SECRET: "client-secret-value",
  IP_OIDC_OPERATOR_GROUP: "ops",
  IP_HYPERVISOR: "fake",
  IP_LLM_KIND: "fake",
  IP_FAKE_SOURCE: "true",
  // The app-docs source is on by default (spec 096); these cases count the sources and handles.
  IP_APP_DOCS: "off",
};
const actor: Actor = {
  kind: "operator",
  subject: "operator",
  issuer: "https://id.example.internal",
};

const setup = () => {
  const ports = buildQaPorts(loadConfig(env), createFakeHypervisor());
  const qa = createQa({
    store: createMemoryStore(),
    llm: ports.llm,
    sources: ports.sources,
    sourceDeadlineMs: 300,
    maxTurns: 10,
    clock: () => new Date(),
    answerDeadlineMs: 10_000,
    judgeDeadlineMs: 10_000,
  });
  const ask = async (question: string, conversationId?: string) => {
    const claim = await qa.claim(actor, { question, conversationId: conversationId ?? null });
    const events: QaEvent[] = [];
    const result = await qa.run(claim, (e) => events.push(e));
    const final = await result.level3;
    return { events, final, conversationId: claim.conversation.id };
  };
  return { ports, ask };
};

const verdicts = (r: { final: { sentences: { citations: { level3: string }[] }[] } }) =>
  r.final.sentences.flatMap((s) => s.citations.map((c) => c.level3));

describe("demo walk", () => {
  it("answers the quickstart question with a live and a document citation, both supported", async () => {
    const { ask } = setup();
    const r = await ask("Which VMs are running on node-a, and where is the backup runbook?");
    expect(r.final.state).toBe("answered");
    expect(r.final.sentences).toHaveLength(2);
    expect(r.final.sentences[0]?.text).toMatch(
      /demo-web and demo-db are running on node-a \[S\d+\]\./,
    );
    expect(r.final.sentences[1]?.text).toContain("runbooks/demo-web.md");
    const citedKinds = r.final.sentences.map(
      (s) => r.final.handles.find((h) => h.handle === s.citations[0]?.handle)?.kind,
    );
    expect(citedKinds).toEqual(["live", "document"]);
    expect(verdicts(r)).toEqual(["supported", "supported"]);
  });

  it("a follow-up cites the earlier handle and does not re-add its chunk", async () => {
    const { ask } = setup();
    const first = await ask("Which VMs are running on node-a, and where is the backup runbook?");
    const docHandle = first.final.handles.find((h) => h.kind === "document")?.handle;
    const r = await ask("Is that runbook current?", first.conversationId);
    expect(r.final.state).toBe("answered");
    const cited = r.final.sentences.flatMap((s) => s.citations.map((c) => c.handle));
    expect(cited).toContain(docHandle);
    // The runbook chunk comes back from the query but stays one carried handle (spec 021).
    const runbook = r.final.handles.filter((h) => h.kind === "document");
    expect(runbook.map((h) => [h.handle, h.carried])).toEqual([[docHandle, true]]);
    expect(verdicts(r).every((v) => v === "supported")).toBe(true);
  });

  it("abstains with the sources searched when nothing matches", async () => {
    const { ask } = setup();
    const r = await ask("What is the warranty on the coffee machine?");
    expect(r.final).toMatchObject({ state: "abstained", abstainReason: "no-hits" });
    expect(r.final.sources.routed).toEqual(["docs", "history", "notes", "hypervisor"]);
  });

  it("names the document source that timed out when it is slow", async () => {
    const { ask, ports } = setup();
    ports.fakeSource?.setSlow(true);
    const r = await ask("Which VMs are running on node-a, and where is the backup runbook?");
    expect(r.final.sources.timedOut).toEqual(["docs"]);
    expect(r.final.state).toBe("answered");
  });

  it("marks a claim the source does not support", async () => {
    const { ask } = setup();
    const r = await ask("Does demo-web have a GPU?");
    expect(verdicts(r)).toEqual(["unsupported"]);
  });

  it("withdraws nothing it cannot cite: a declined answer abstains", async () => {
    const { ask } = setup();
    const r = await ask("Who owns the backup runbook?");
    expect(r.final).toMatchObject({ state: "abstained", abstainReason: "no-support" });
  });

  it("lists stopped VMs for the MCP step", async () => {
    const { ask } = setup();
    const r = await ask("Which VMs are stopped?");
    expect(r.final.sentences[0]?.text).toMatch(/demo-off.* stopped/);
  });
});
