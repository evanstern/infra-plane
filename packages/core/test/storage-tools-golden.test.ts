// T011: the golden tool list of the storage operations (spec 060): what a surface lists for them
// (name, description, hints, requirement and input schema). A change to any is a deliberate
// change of the agent's contract: regenerate with UPDATE_GOLDEN=1 and review the diff.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { DEFAULT_AGENT_TOOL_SET, operationRegistry } from "../src/index.js";

const GOLDEN = join(dirname(fileURLToPath(import.meta.url)), "fixtures/storage-tools.golden.json");
const IDS = ["list_storage", "get_share", "get_storage_forecast", "propose_remount"];

describe("storage tools golden", () => {
  it("lists the four tools in registry order with their schemas", () => {
    const tools = operationRegistry.list
      .filter((o) => IDS.includes(o.id))
      .map((o) => ({
        name: o.id,
        description: o.description,
        effect: o.effect,
        hints: o.hints ?? null,
        requires: o.requires ?? null,
        inputSchema: z.toJSONSchema(o.input),
      }));
    expect(tools.map((t) => t.name)).toEqual(IDS);
    expect(DEFAULT_AGENT_TOOL_SET.operations.filter((id) => IDS.includes(id))).toEqual(IDS);
    const text = `${JSON.stringify(tools, null, 2)}\n`;
    if (process.env.UPDATE_GOLDEN === "1") writeFileSync(GOLDEN, text);
    expect(JSON.parse(text)).toEqual(JSON.parse(readFileSync(GOLDEN, "utf8")));
  });
});
