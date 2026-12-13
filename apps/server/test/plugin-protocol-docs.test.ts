// docs/plugin-protocol/*.schema.json stay in step with the zod plugin protocol (spec 126 D1). These
// read files, so they live here: the contracts package may use only zod (ADR-0021).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PLUGIN_SCHEMA_FILES } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { z } from "zod";

const dir = resolve(dirname(fileURLToPath(import.meta.url)), "../../../docs/plugin-protocol");

describe("docs/plugin-protocol", () => {
  const generate = (schema: z.ZodType): unknown =>
    JSON.parse(JSON.stringify(z.toJSONSchema(schema, { io: "output", target: "draft-2020-12" })));

  it("matches the schemas generated from the zod protocol (UPDATE_PLUGIN_SCHEMAS=1 rewrites them)", () => {
    if (process.env.UPDATE_PLUGIN_SCHEMAS === "1") {
      mkdirSync(dir, { recursive: true });
      for (const [file, schema] of Object.entries(PLUGIN_SCHEMA_FILES)) {
        writeFileSync(resolve(dir, file), `${JSON.stringify(generate(schema), null, 2)}\n`);
      }
    }
    for (const [file, schema] of Object.entries(PLUGIN_SCHEMA_FILES)) {
      expect(JSON.parse(readFileSync(resolve(dir, file), "utf8")), file).toEqual(generate(schema));
    }
  });

  it("holds no schema file the protocol does not name", () => {
    const files = readdirSync(dir).filter((f) => f.endsWith(".schema.json"));
    expect(files.sort()).toEqual(Object.keys(PLUGIN_SCHEMA_FILES).sort());
  });
});
