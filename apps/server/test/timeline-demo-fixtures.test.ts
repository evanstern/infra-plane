// The CI e2e seeds the Timeline from deploy/demo/backups. Two backups of one subject at the same
// instant are two events with different ids, but they render as identical rows, and e2e/timeline.spec
// reads a repeated row as a repeated event once the list is long enough to page. The fixtures must
// give every backup its own time.
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { timelinePageSchema } from "@infra-plane/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const REPO = resolve(import.meta.dirname, "../../..");
let h: Harness | undefined;
let tmp: string | undefined;
afterEach(async () => {
  await h?.close();
  if (tmp) rmSync(tmp, { recursive: true, force: true });
  h = undefined;
  tmp = undefined;
});

const rowKeys = async (dir: string): Promise<{ ids: string[]; keys: string[] }> => {
  h = await startHarness({ archiveDir: dir });
  const r = await signIn(h, "operator@example.internal");
  const headers = { cookie: `ip_session=${r.cookie}`, origin: ORIGIN };
  const ids: string[] = [];
  const keys: string[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < 50; i++) {
    const q = new URLSearchParams({ limit: "2", kind: "backup.run" });
    if (cursor) q.set("cursor", cursor);
    const res = await h.app.request(`/api/timeline?${q}`, { headers });
    const page = timelinePageSchema.parse(await res.json());
    for (const e of page.events) {
      ids.push(e.id);
      keys.push(`${e.at}|${e.summary}`);
    }
    cursor = page.nextCursor;
    if (!cursor) break;
  }
  return { ids, keys };
};

const copyFixtures = (): string => {
  tmp = mkdtempSync(join(tmpdir(), "demo-backups-"));
  cpSync(join(REPO, "deploy/demo/backups"), tmp, { recursive: true });
  return tmp;
};

describe("demo backup fixtures on the Timeline", () => {
  it("one time for every file, as a checkout leaves them, repeats a row (the CI failure)", async () => {
    const dir = copyFixtures();
    execFileSync("find", [dir, "-type", "f", "-exec", "touch", "-t", "202612010300", "{}", "+"]);
    const { ids, keys } = await rowKeys(dir);
    expect(new Set(ids).size).toBe(ids.length); // the timeline itself never repeats an event
    expect(new Set(keys).size).toBeLessThan(keys.length); // but two events look the same
  });

  it("the backdating script leaves no two backups at one instant", async () => {
    const dir = copyFixtures();
    const stamp = new Date("2026-12-05T00:00:00Z");
    execFileSync("find", [
      dir,
      "-type",
      "f",
      "-exec",
      "touch",
      "-d",
      stamp.toISOString(),
      "{}",
      "+",
    ]);
    utimesSync(dir, stamp, stamp);
    execFileSync("bash", [join(REPO, "scripts/backdate-demo-backups.sh"), dir]);
    const { ids, keys } = await rowKeys(dir);
    expect(ids.length).toBeGreaterThan(1);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
