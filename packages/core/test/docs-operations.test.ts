// Spec 096 D4, ADR-0081: the docs tools over a wiki port, and the document chunk they make.
import type { ToolStepView } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  ASSIST_BASE_TOOLS,
  ASSIST_PROFILES,
  type AuditInput,
  assistProfileView,
  invokeOperation,
  type OperationServices,
  operationRegistry,
  portFeatures,
  runToolPhase,
  type WikiPort,
  type WikiReadResult,
} from "../src/index.js";
import { operator } from "./support/qa-harness.js";
import { createStubLlm } from "./support/stub-llm.js";

const note = (over: Record<string, unknown> = {}) => ({
  name: "create-a-schedule",
  title: "Create a schedule",
  description: "How to make a job repeat.",
  kind: "task" as const,
  page: "/agents",
  related: [],
  text: "# Create a schedule\n\nChoose New schedule.",
  links: [{ name: "agents", title: "Agents page" }],
  ...over,
});

const makeWiki = (name = "app-docs"): WikiPort => ({
  describe: () => ({ name, label: "App docs", version: "1.2.3" }),
  index: () => [
    {
      heading: "Tasks",
      notes: [
        {
          name: "create-a-schedule",
          title: "Create a schedule",
          description: "How to make a job repeat.",
          kind: "task",
        },
      ],
    },
  ],
  search: (q, limit) =>
    q.includes("schedule")
      ? [
          {
            name: "create-a-schedule",
            title: "Create a schedule",
            description: "How to make a job repeat.",
            snippet: "Choose New schedule.",
          },
        ].slice(0, limit)
      : [],
  read: (n, section): WikiReadResult =>
    n !== "create-a-schedule"
      ? { found: false, missing: "note", message: `no note is named "${n}"` }
      : section === "Nope"
        ? { found: false, missing: "section", message: "no such section", sections: ["Steps"] }
        : { found: true, note: note(section ? { text: "## Steps\n\nDo it." } : {}) },
});

const makeServices = (wikis?: Map<string, WikiPort>) => {
  const entries: AuditInput[] = [];
  const services = {
    audit: {
      record: async (i: AuditInput) => {
        entries.push(i);
        return i as never;
      },
      verify: async () => ({ intact: true as const }),
    },
    clock: () => new Date("2026-12-13T10:00:00Z"),
    ...(wikis ? { wikis } : {}),
  } as unknown as OperationServices;
  return { services, entries };
};

const NOW = new Date("2026-12-13T10:00:00Z");
const wikis = () => new Map([["app-docs", makeWiki()]]);

const invoke = (services: OperationServices, name: string, args: unknown) =>
  invokeOperation(operationRegistry, name, args, {
    services,
    actor: operator,
    surface: "ui",
    via: "assistant",
  });

describe("docs_index, docs_search, docs_read", () => {
  it("are read operations that need a configured wiki", () => {
    for (const id of ["docs_index", "docs_search", "docs_read"]) {
      const op = operationRegistry.get(id);
      expect(op?.effect).toBe("read");
      expect(op?.requires).toEqual({ port: "wikis", feature: "configured" });
    }
  });

  it("docs_index lists the sections and the configured wikis; wiki defaults to app-docs", async () => {
    const { services } = makeServices(wikis());
    const out = await invoke(services, "docs_index", {});
    expect(out.kind).toBe("ok");
    if (out.kind !== "ok") return;
    expect(out.value).toMatchObject({
      wiki: "app-docs",
      version: "1.2.3",
      wikis: [{ name: "app-docs", label: "App docs" }],
      sections: [{ heading: "Tasks" }],
    });
  });

  it("docs_search returns ranked hits and honours the limit default", async () => {
    const { services } = makeServices(wikis());
    const out = await invoke(services, "docs_search", { query: "create a schedule" });
    expect(out.kind === "ok" && out.value).toMatchObject({
      wiki: "app-docs",
      hits: [{ name: "create-a-schedule", snippet: "Choose New schedule." }],
    });
  });

  it("docs_read returns the note with its page, links and version", async () => {
    const { services } = makeServices(wikis());
    const out = await invoke(services, "docs_read", { note: "create-a-schedule" });
    expect(out.kind === "ok" && out.value).toMatchObject({
      wiki: "app-docs",
      version: "1.2.3",
      note: { name: "create-a-schedule", page: "/agents", links: [{ name: "agents" }] },
    });
  });

  it("refuses an unknown note, an unknown section and an unknown wiki as not-found", async () => {
    const { services } = makeServices(wikis());
    for (const [name, args] of [
      ["docs_read", { note: "nope" }],
      ["docs_read", { note: "create-a-schedule", section: "Nope" }],
      ["docs_read", { note: "create-a-schedule", wiki: "other" }],
      ["docs_search", { query: "x", wiki: "other" }],
      ["docs_index", { wiki: "other" }],
    ] as const) {
      const out = await invoke(services, name, args);
      expect(out.kind, name).toBe("refused");
      if (out.kind === "refused") expect(out.code).toBe("not-found");
    }
  });

  it("refuses as unsupported when no wiki is configured", async () => {
    const { services } = makeServices();
    const out = await invoke(services, "docs_index", {});
    expect(out.kind).toBe("refused");
  });

  it("audits each call as a read", async () => {
    const { services, entries } = makeServices(wikis());
    await invoke(services, "docs_read", { note: "create-a-schedule" });
    expect(entries.map((e) => e.kind)).toEqual(["read", "read"]);
  });
});

describe("the base tool set", () => {
  it("names the docs search and read tools (docs_index is left out for the 15-tool budget, spec 120)", () => {
    expect(ASSIST_BASE_TOOLS).toEqual(expect.arrayContaining(["docs_search", "docs_read"]));
    expect(ASSIST_BASE_TOOLS).not.toContain("docs_index");
  });

  it("offers them on every profile only when a wiki is configured", () => {
    const base = ASSIST_PROFILES[0];
    if (!base) throw new Error("no profile");
    const features = (w?: Map<string, WikiPort>) =>
      portFeatures({
        hypervisor: { capabilities: () => ({}) } as never,
        ...(w ? { wikis: w } : {}),
      });
    const ids = (w?: Map<string, WikiPort>) =>
      assistProfileView(operationRegistry, base, features(w)).tools.map((t) => t.id);
    expect(ids(wikis())).toEqual(expect.arrayContaining(["docs_search", "docs_read"]));
    expect(ids()).not.toContain("docs_read");
    expect(ids(new Map())).not.toContain("docs_read");
  });
});

describe("document chunks from the tool loop", () => {
  const phase = async (calls: { name: string; args: unknown }[]) => {
    const { services } = makeServices(wikis());
    const llm = createStubLlm({
      tools: (_r, step) =>
        step === 0
          ? {
              kind: "calls",
              calls: calls.map((c, i) => ({ id: `c${i}`, name: c.name, arguments: c.args })),
            }
          : { kind: "done" },
    });
    const events: ToolStepView[] = [];
    const out = await runToolPhase({
      llm,
      operations: ["docs_index", "docs_search", "docs_read"].flatMap((id) => {
        const op = operationRegistry.get(id);
        return op ? [op] : [];
      }),
      services,
      actor: operator,
      surface: "ui",
      conversationId: "urn:c1",
      turnId: "urn:a1",
      question: "how do I create a schedule?",
      sourceTitles: [],
      deadline: new Date(NOW.getTime() + 60_000),
      clock: () => NOW,
      emit: (s) => events.push(s),
    });
    return out;
  };

  it("makes a document chunk of a docs_read with the note id and the app version", async () => {
    const out = await phase([{ name: "docs_read", args: { note: "create-a-schedule" } }]);
    expect(out.chunks).toHaveLength(1);
    expect(out.chunks[0]).toMatchObject({
      source: "app-docs",
      itemId: "create-a-schedule",
      kind: "document",
      title: "App docs: Create a schedule",
      ref: { version: "1.2.3", url: null },
    });
    expect(out.chunks[0]?.text).toContain("Page: /agents");
    expect(out.chunks[0]?.text).toContain("Choose New schedule.");
  });

  it("uses <note>#<section> as the item id when a section was read", async () => {
    const out = await phase([
      { name: "docs_read", args: { note: "create-a-schedule", section: "Steps" } },
    ]);
    expect(out.chunks[0]).toMatchObject({ itemId: "create-a-schedule#Steps", kind: "document" });
  });

  it("makes no chunk of docs_index or docs_search, and none of a not-found read", async () => {
    const out = await phase([
      { name: "docs_index", args: {} },
      { name: "docs_search", args: { query: "schedule" } },
      { name: "docs_read", args: { note: "nope" } },
    ]);
    expect(out.chunks).toEqual([]);
    expect(out.steps.map((s) => s.state)).toEqual(["succeeded", "succeeded", "refused"]);
  });
});
