// Spec 132: the front matter parser reads the `entities` list and nothing else goes wrong.
import { describe, expect, it } from "vitest";
import { declaredEntities, frontMatterBlock } from "../src/index.js";

describe("declaredEntities", () => {
  it("reads a flow list", () => {
    expect(declaredEntities("---\nentities: [vm:101, service:emby]\n---\n# Title")).toEqual([
      "vm:101",
      "service:emby",
    ]);
  });

  it("reads a block list and a single string", () => {
    expect(declaredEntities("---\nentities:\n  - vm:7\n  - node:a\n---\nbody")).toEqual([
      "vm:7",
      "node:a",
    ]);
    expect(declaredEntities("---\nentities: stack:h/s\n---\n")).toEqual(["stack:h/s"]);
  });

  it("keeps order, drops repeats, invalid keys and non-strings", () => {
    const text = "---\nentities: [vm:1, nonsense, vm:1, 5, host:h1, vm:0]\n---\n";
    expect(declaredEntities(text)).toEqual(["vm:1", "host:h1"]);
  });

  it("declares nothing without front matter, with broken YAML or an unclosed block", () => {
    expect(declaredEntities("# Just a document\nentities: [vm:1]")).toEqual([]);
    expect(declaredEntities("---\nentities: [vm:1\n---\n")).toEqual([]);
    expect(declaredEntities("---\nentities: [vm:1]\nno close")).toEqual([]);
    expect(declaredEntities("---\n- a\n- b\n---\n")).toEqual([]);
  });

  it("accepts a byte-order mark, CRLF line ends and a `...` closer", () => {
    expect(declaredEntities("﻿---\r\nentities: [vm:3]\r\n---\r\nx")).toEqual(["vm:3"]);
    expect(declaredEntities("---\nentities: [vm:4]\n...\nx")).toEqual(["vm:4"]);
  });

  it("ignores a block longer than the limit", () => {
    const long = `---\nentities: [vm:1]\nnote: ${"x".repeat(9_000)}\n---\n`;
    expect(frontMatterBlock(long)).toBeNull();
    expect(declaredEntities(long)).toEqual([]);
  });
});
