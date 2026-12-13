// Spec 132: the fake knowledge-graph source and the demo documents that carry front matter.
import { declaredEntities, PortError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import {
  createFakeKnowledgeGraphSource,
  createFakeSource,
  DEMO_CORPUS,
  DEMO_ENGINE_EDGES,
} from "../src/index.js";

const deadline = () => new Date(Date.now() + 1_000);

describe("fake knowledge-graph source", () => {
  it("returns the demo edges and can be taken down", async () => {
    const src = createFakeKnowledgeGraphSource();
    expect(await src.edges(deadline())).toEqual(DEMO_ENGINE_EDGES);
    src.setDown(true);
    await expect(src.edges(deadline())).rejects.toBeInstanceOf(PortError);
  });
});

describe("demo documents", () => {
  it("a search for vm:9001 finds one declared document and one guess", async () => {
    const src = createFakeSource({ name: "docs", items: DEMO_CORPUS });
    const hits = await src.search("vm:9001", deadline());
    const items = await Promise.all(hits.map((h) => src.fetch(h.id, deadline())));
    const declared = items.filter((i) => declaredEntities(i?.content ?? "").includes("vm:9001"));
    expect(declared.map((i) => i?.id)).toEqual(["vm-9001-notes"]);
    expect(hits.map((h) => h.id).sort()).toEqual(["rack-notes", "vm-9001-notes"]);
  });
});
