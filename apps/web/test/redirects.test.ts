// Spec 032, T003: the redirects of D2 and D3. Each loader answers with a status and a Location;
// the query string is carried over.
import { describe, expect, it } from "vitest";
import { loader as homeLoader } from "../app/routes/home";
import { loader as backupsRedirect } from "../app/routes/redirect.backups";
import { loader as backupKeyRedirect } from "../app/routes/redirect.backups.$key";
import { loader as vmRedirect } from "../app/routes/redirect.vms.$vmid";

const req = (path: string) => new Request(`http://localhost${path}`);
// The loaders read only `request` and `params`; the rest of the loader args are not used.
type Call = (args: { request: Request; params: Record<string, string> }) => Response;

function run(loader: unknown, path: string, params: Record<string, string> = {}) {
  const res = (loader as Call)({ request: req(path), params });
  return { status: res.status, location: res.headers.get("Location") };
}

describe("redirects", () => {
  it("sends / to the first available section with a 302 (D2)", () => {
    expect(run(homeLoader, "/")).toEqual({ status: 302, location: "/inbox" });
  });

  it("sends /vms/:vmid to /estate/vms/:vmid with a 301, keeping the query", () => {
    expect(run(vmRedirect, "/vms/9001", { vmid: "9001" })).toEqual({
      status: 301,
      location: "/estate/vms/9001",
    });
    expect(run(vmRedirect, "/vms/9001?x=1&y=2", { vmid: "9001" }).location).toBe(
      "/estate/vms/9001?x=1&y=2",
    );
  });

  it("sends /backups to /estate/reports/backups with a 301, keeping the query", () => {
    expect(run(backupsRedirect, "/backups")).toEqual({
      status: 301,
      location: "/estate/reports/backups",
    });
    expect(run(backupsRedirect, "/backups?x=1").location).toBe("/estate/reports/backups?x=1");
  });

  it("sends /backups/vm:<id> to the VM's Backups tab", () => {
    expect(run(backupKeyRedirect, "/backups/vm%3A9001", { key: "vm:9001" })).toEqual({
      status: 301,
      location: "/estate/vms/9001/backups",
    });
    expect(run(backupKeyRedirect, "/backups/vm%3A9001?x=1", { key: "vm:9001" }).location).toBe(
      "/estate/vms/9001/backups?x=1",
    );
  });

  it("sends /backups/service:<name> to the report's subject page", () => {
    expect(run(backupKeyRedirect, "/backups/service%3Aphotos", { key: "service:photos" })).toEqual({
      status: 301,
      location: "/estate/reports/backups/service%3Aphotos",
    });
  });

  it("sends a malformed key to the report's subject page, which shows not-found", () => {
    for (const key of ["vm:abc", "vm:", "nonsense", "vm:9001/../x"]) {
      const { status, location } = run(backupKeyRedirect, "/backups/x", { key });
      expect(status, key).toBe(301);
      expect(location, key).toBe(`/estate/reports/backups/${encodeURIComponent(key)}`);
    }
  });
});

describe("agent keys redirect (spec 163 D7)", () => {
  it("sends /agent-keys to the Agent keys section of Settings with a 302", async () => {
    const { loader } = await import("../app/routes/agent-keys");
    const res = (loader as unknown as () => Response)();
    expect({ status: res.status, location: res.headers.get("Location") }).toEqual({
      status: 302,
      location: "/settings?open=agent-keys",
    });
  });
});
