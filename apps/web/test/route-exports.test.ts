// Spec 043 (D15): a route module's non-route exports are left out of its client chunk by React
// Router's route-chunk splitting, so a clientLoader that calls one fails only in the production
// build. Shared loader code lives in app/lib; nothing under app/ imports from a route module.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const APP = join(__dirname, "../app");

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });

describe("route modules", () => {
  it("are imported by nothing under app/ (routes.ts only names them by path)", () => {
    const offenders = sources(APP)
      .filter((f) => !f.endsWith("routes.ts"))
      .filter((f) => /from\s+["'](~|\.\.?)\/(.*\/)?routes\//.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
});
