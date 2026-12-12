import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { APP_PAGE_PATTERNS } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";

const help = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "docs", "help");

describe("docs/help operator guides (spec 096 D2)", () => {
  const files = readdirSync(help).filter((f) => f.endsWith(".md"));

  it("has guides", () => {
    expect(files.length).toBeGreaterThanOrEqual(10);
  });

  it.each(files)("%s names a page the app serves, and carries no site data", (file) => {
    const text = readFileSync(join(help, file), "utf8");
    const page = /^page:\s*(\S+)\s*$/m.exec(text)?.[1];
    expect(page, `${file} has a page`).toBeDefined();
    expect(APP_PAGE_PATTERNS).toContain(page);
    expect(/^title:\s*\S/m.test(text)).toBe(true);
    expect(text).not.toMatch(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/);
  });
});
