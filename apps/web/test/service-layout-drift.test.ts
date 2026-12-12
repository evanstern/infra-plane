// Spec 056 US4: the service layout loader reads the service's disagreements and lists the Docs tab
// when there are any, even for an entry with no document references.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadServiceLayout } from "../app/lib/service-layout";
import { shopEntry } from "./coverage-fixtures";
import { DISAGREEMENTS } from "./drift-fixtures";

const getService = vi.fn();
const getServiceDisagreements = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getService: (...a: unknown[]) => getService(...a),
  getServiceDisagreements: (...a: unknown[]) => getServiceDisagreements(...a),
  getCoverage: async () => ({ columns: [], rows: [], sources: [] }),
  getInventory: async () => ({ nodes: [], vms: [], stale: false, confirmedAt: null }),
  getRuntimeHosts: async () => [],
  getBackupSubject: async () => {
    throw new Error("none");
  },
  listTimeline: async () => ({ events: [], nextCursor: null, unreachable: [] }),
  getEntityHealth: async () => {
    throw new Error("none");
  },
}));

beforeEach(() => {
  getService.mockReset();
  getServiceDisagreements.mockReset();
});

describe("loadServiceLayout disagreements", () => {
  it("carries them and lists the Docs tab for an entry with no references", async () => {
    getService.mockResolvedValue({ ...shopEntry, docs: [] });
    getServiceDisagreements.mockResolvedValue(DISAGREEMENTS);
    const data = await loadServiceLayout("shop");
    expect(getServiceDisagreements).toHaveBeenCalledWith("shop");
    expect(data.disagreements).toEqual(DISAGREEMENTS);
    expect(data.tabs).toContain("docs");
  });

  it("leaves them out, and the Docs tab with them, when the read fails", async () => {
    getService.mockResolvedValue({ ...shopEntry, docs: [] });
    getServiceDisagreements.mockImplementation(() => Promise.reject(new Error("boom")));
    const data = await loadServiceLayout("shop");
    expect(data.disagreements).toEqual([]);
    expect(data.tabs).not.toContain("docs");
  });
});
