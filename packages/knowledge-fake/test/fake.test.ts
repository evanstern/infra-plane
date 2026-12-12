import {
  type KnowledgeRecord,
  newKnowledgeUrn,
  PortError,
  recordFromDraft,
} from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createFakeKnowledgeStore } from "../src/index.js";

const soon = () => new Date(Date.now() + 5000);
const lesson = (): KnowledgeRecord =>
  recordFromDraft(
    {
      type: "lesson",
      title: "Restart the relay after a certificate renewal",
      body: "The relay keeps the old certificate until it restarts. [S1]",
      tags: ["relay"],
      sources: [{ ref: "source:docs/relay.md", title: "Relay notes" }],
      conversationId: "urn:infra-plane:conversation:0190c3a0-0000-7000-8000-000000000001",
    },
    { id: newKnowledgeUrn("lesson"), createdBy: "operator:alice", createdAt: new Date(0) },
  );

describe("knowledge-fake", () => {
  it("puts, gets and deletes a record by URN", async () => {
    const s = createFakeKnowledgeStore();
    const r = lesson();
    expect(await s.put(r, soon())).toEqual(r);
    expect(await s.get(r.id, soon())).toEqual(r);
    expect(await s.delete(r.id, soon())).toBe(true);
    expect(await s.get(r.id, soon())).toBeNull();
    expect(await s.delete(r.id, soon())).toBe(false);
  });

  it("refuses a second put of the same URN with Exists", async () => {
    const s = createFakeKnowledgeStore();
    const r = lesson();
    await s.put(r, soon());
    await expect(s.put(r, soon())).rejects.toMatchObject({ code: "Exists" });
  });

  it("read-only refuses writes; down is Unreachable", async () => {
    const ro = createFakeKnowledgeStore({ readOnly: true });
    expect(ro.capabilities().write).toBe(false);
    await expect(ro.put(lesson(), soon())).rejects.toBeInstanceOf(PortError);
    const s = createFakeKnowledgeStore();
    s.setDown(true);
    await expect(s.get("urn:infra-plane:lesson:x", soon())).rejects.toMatchObject({
      code: "Unreachable",
    });
  });
});

describe("knowledge-fake postmortems (spec 066)", () => {
  const INCIDENT = "0197a000-0000-7000-8000-000000000001";
  const postmortem = (): KnowledgeRecord =>
    ({
      ...lesson(),
      id: `urn:infra-plane:postmortem:${INCIDENT}`,
      type: "postmortem",
      incidentId: INCIDENT,
      conversationId: undefined,
    }) as unknown as KnowledgeRecord;

  it("declares the postmortem type", () => {
    expect(createFakeKnowledgeStore().capabilities().types).toContain("postmortem");
  });

  it("puts, gets and deletes a postmortem by its URN", async () => {
    const s = createFakeKnowledgeStore();
    const r = postmortem();
    await s.put(r, soon());
    expect((await s.get(r.id, soon()))?.id).toBe(r.id);
    expect(await s.delete(r.id, soon())).toBe(true);
  });
});
