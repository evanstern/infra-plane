import { newKnowledgeUrn, PortError, recordFromDraft } from "@infra-plane/core";
import { afterEach, describe, expect, it } from "vitest";
import {
  createAkashicKnowledgeStore,
  parseEntryBody,
  renderEntryBody,
  typeTag,
  urnTag,
} from "../src/index.js";
import { type FakeAkashic, startFakeAkashic } from "./server.js";

const soon = () => new Date(Date.now() + 5000);
const meta = (id: string) => ({
  id,
  createdBy: "operator:alice",
  createdAt: new Date("2026-01-01T00:00:00Z"),
});
const common = {
  title: "Restart the relay after a certificate renewal",
  body: "The relay keeps the old certificate until it restarts. [S1]",
  tags: ["relay"],
  sources: [{ ref: "source:docs/relay.md", title: "Relay notes" }],
  conversationId: "urn:infra-plane:conversation:0190c3a0-0000-7000-8000-000000000001",
};
const lesson = () => {
  const id = newKnowledgeUrn("lesson");
  return recordFromDraft({ type: "lesson", ...common }, meta(id));
};
const decision = () => {
  const id = newKnowledgeUrn("decision");
  return recordFromDraft(
    {
      type: "decision",
      ...common,
      context: "Two ways to publish.",
      options: ["Floating tag", "Pinned digest"],
      choice: "Pinned digest",
      reasons: ["Reproducible"],
    },
    meta(id),
  );
};

let fake: FakeAkashic;
const make = (extra: { readOnly?: boolean } = {}) => {
  fake = startFakeAkashic();
  return createAkashicKnowledgeStore({ name: "k", transport: () => fake.transport(), ...extra });
};
afterEach(async () => {
  await fake.close();
});

describe("knowledge-akashic", () => {
  it("declares itself as akashic, writable, holding lessons, decisions and postmortems", () => {
    const k = make();
    expect(k.kind).toBe("akashic");
    expect(k.capabilities()).toEqual({ write: true, types: ["lesson", "decision", "postmortem"] });
  });

  it("writes a lesson as a tagged notes entry: type tag, URN tag, then the operator's tags", async () => {
    const k = make();
    const r = lesson();
    expect(await k.put(r, soon())).toEqual(r);
    const add = fake.calls.find((c) => c.tool === "add_knowledge");
    expect(add?.args).toMatchObject({
      title: r.title,
      category: "notes",
      scope: "global",
      tags: [typeTag("lesson"), urnTag(r.id), "relay"],
    });
    const [stored] = [...fake.entries.values()];
    expect(stored?.body).toContain("The relay keeps the old certificate");
    expect(stored?.body).toContain("## Sources");
    expect(parseEntryBody(stored?.body ?? "")).toEqual({ ok: true, record: r });
  });

  it("writes a decision with its context, options, choice and reasons in the readable body", async () => {
    const k = make();
    const r = decision();
    await k.put(r, soon());
    const add = fake.calls.find((c) => c.tool === "add_knowledge");
    expect(((add?.args ?? {}) as { tags: string[] }).tags.slice(0, 2)).toEqual([
      "infra-plane:decision",
      r.id,
    ]);
    const body = renderEntryBody(r);
    for (const h of ["## Context", "## Options", "## Choice", "## Reasons"]) {
      expect(body).toContain(h);
    }
    expect(await k.get(r.id, soon())).toEqual(r);
  });

  it("gets a record by its URN tag, and null for an unknown URN", async () => {
    const k = make();
    const r = lesson();
    await k.put(r, soon());
    expect(await k.get(r.id, soon())).toEqual(r);
    expect(await k.get(newKnowledgeUrn("lesson"), soon())).toBeNull();
    expect(await k.get("not-a-urn", soon())).toBeNull();
  });

  it("treats entries: null from the tag lookup as no ids: get is null, first put succeeds, delete is false", async () => {
    const k = make();
    fake.nullWhenEmpty = true;
    const r = lesson();
    expect(await k.get(r.id, soon())).toBeNull();
    expect(await k.delete(r.id, soon())).toBe(false);
    await k.put(r, soon());
    expect(await k.get(r.id, soon())).toEqual(r);
  });

  it("refuses a second put of the same URN with Exists, writing nothing more", async () => {
    const k = make();
    const r = lesson();
    await k.put(r, soon());
    await expect(k.put(r, soon())).rejects.toMatchObject({ code: "Exists" });
    expect(fake.calls.filter((c) => c.tool === "add_knowledge")).toHaveLength(1);
  });

  it("deletes by URN, true once and false after", async () => {
    const k = make();
    const r = lesson();
    await k.put(r, soon());
    expect(await k.delete(r.id, soon())).toBe(true);
    expect(fake.entries.size).toBe(0);
    expect(await k.get(r.id, soon())).toBeNull();
    expect(await k.delete(r.id, soon())).toBe(false);
  });

  it("never deletes a stray entry that carries the tag but not the record", async () => {
    const k = make();
    const urn = newKnowledgeUrn("lesson");
    const strayId = fake.seed({ title: "Operator note", body: "Not ours.", tags: [urn] });
    expect(await k.get(urn, soon()).catch((e: unknown) => e)).toBeInstanceOf(PortError);
    await expect(k.delete(urn, soon())).rejects.toBeInstanceOf(PortError);
    expect(fake.entries.has(strayId)).toBe(true);
  });

  it("read-only refuses writes and deletes", async () => {
    const k = make({ readOnly: true });
    expect(k.capabilities().write).toBe(false);
    await expect(k.put(lesson(), soon())).rejects.toMatchObject({ code: "Unsupported" });
    await expect(k.delete(newKnowledgeUrn("lesson"), soon())).rejects.toMatchObject({
      code: "Unsupported",
    });
  });

  it("an error result from Akashic is Invalid and does not echo Akashic's text", async () => {
    const k = make();
    fake.failNext("add_knowledge", "secret-ish detail");
    const err = await k.put(lesson(), soon()).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "Invalid" });
    expect((err as Error).message).not.toContain("secret-ish");
  });
});
