// Spec 046 T012 to T014: the pure helpers behind the matrix, the service page and the edit form.
import type { CatalogEntryView, CoverageRow } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { ApiError, readErrorEnvelope } from "../app/lib/api";
import {
  COLUMN_LABELS,
  columnHeadingHref,
  entryFromForm,
  formFromEntry,
  gapCells,
  isGapCell,
  placementEntityKey,
  placementText,
  serviceAddress,
  serviceTabs,
  validateServiceName,
} from "../app/lib/services";

const cell = (over: Partial<CoverageRow["cells"][number]>): CoverageRow["cells"][number] => ({
  column: "documented",
  family: "coverage",
  state: "covered",
  label: "Documented",
  href: "/estate/services/shop/docs",
  reason: null,
  ...over,
});

const entry = (over: Partial<CatalogEntryView> = {}): CatalogEntryView => ({
  name: "shop",
  displayName: "The shop",
  purpose: "Sells things.",
  placement: { stack: "docker-example-01/shop" },
  docs: [{ title: "Runbook", ref: "https://wiki.example.internal/shop" }],
  backup: { expected: "subject", subject: "service:shop" },
  notes: "",
  dependsOn: [],
  version: 3,
  updatedAt: "2026-12-11T10:00:00.000Z",
  updatedBy: null,
  sourceId: null,
  ...over,
});

describe("addresses and headings", () => {
  it("builds service addresses with an optional tab", () => {
    expect(serviceAddress("shop")).toBe("/estate/services/shop");
    expect(serviceAddress("shop", "backups")).toBe("/estate/services/shop/backups");
  });

  it("names every column and links only Monitored and the backup columns", () => {
    expect(COLUMN_LABELS["backed-up"]).toBe("Backed up");
    expect(COLUMN_LABELS["needs-you"]).toBe("Needs you");
    expect(columnHeadingHref("monitored")).toBe("/estate/reports/health");
    expect(columnHeadingHref("backed-up")).toBe("/estate/reports/backups");
    expect(columnHeadingHref("restore-tested")).toBe("/estate/reports/backups");
    expect(columnHeadingHref("documented")).toBeNull();
    expect(columnHeadingHref("needs-you")).toBeNull();
  });
});

describe("gap cells", () => {
  it("counts coverage gaps, backup flags and checks that are not up; never covered or a count", () => {
    expect(isGapCell(cell({ state: "gap" }))).toBe(true);
    expect(isGapCell(cell({ state: "not-applicable" }))).toBe(false);
    expect(isGapCell(cell({}))).toBe(false);
    expect(isGapCell(cell({ family: "backup-flag", state: "overdue" }))).toBe(true);
    expect(isGapCell(cell({ family: "check", state: "down" }))).toBe(true);
    expect(isGapCell(cell({ family: "check", state: "up" }))).toBe(false);
    expect(isGapCell(cell({ family: "verification", state: "verified" }))).toBe(false);
    expect(isGapCell(cell({ family: "verification", state: "failed" }))).toBe(true);
    expect(isGapCell(cell({ family: "restore-proof", state: "passed" }))).toBe(false);
    expect(isGapCell(cell({ family: "count", state: "3" }))).toBe(false);
  });

  it("lists a row's gap cells only", () => {
    const row: CoverageRow = {
      service: "shop",
      displayName: null,
      entity: "service:shop",
      gaps: 1,
      cells: [cell({}), cell({ column: "image-pinned", state: "gap", label: "Unpinned" })],
    };
    expect(gapCells(row).map((c) => c.column)).toEqual(["image-pinned"]);
  });
});

describe("placement", () => {
  it("words each placement and gives its entity key", () => {
    expect(placementText({ stack: "docker-example-01/shop" })).toBe(
      "stack shop on docker-example-01",
    );
    expect(placementText({ host: "docker-example-01" })).toBe("host docker-example-01");
    expect(placementText({ vmid: 9001 })).toBe("VM 9001");
    expect(placementText(null)).toBe("not placed");
    expect(placementEntityKey({ stack: "docker-example-01/shop" })).toBe(
      "stack:docker-example-01/shop",
    );
    expect(placementEntityKey({ host: "h" })).toBe("host:h");
    expect(placementEntityKey({ vmid: 9001 })).toBe("vm:9001");
    expect(placementEntityKey(null)).toBeNull();
  });
});

describe("service tabs", () => {
  const base = {
    backups: false,
    health: false,
    logs: false,
    docs: false,
  };
  it("always has Overview and Changes, and each other tab only with content", () => {
    expect(serviceTabs(base)).toEqual(["overview", "changes"]);
    expect(serviceTabs({ backups: true, health: true, logs: true, docs: true })).toEqual([
      "overview",
      "backups",
      "health",
      "changes",
      "logs",
      "docs",
    ]);
  });
});

describe("the edit form", () => {
  it("round-trips an entry through the form and back to a request", () => {
    const form = formFromEntry(entry());
    expect(form.name).toBe("shop");
    expect(form.placementKind).toBe("stack");
    expect(form.placementValue).toBe("docker-example-01/shop");
    expect(form.backupKind).toBe("subject");
    expect(form.backupValue).toBe("service:shop");
    const withLinks = formFromEntry(entry({ dependsOn: [{ service: "proxy", label: "reads" }] }));
    expect(entryFromForm(withLinks, 3).ok && entryFromForm(withLinks, 3)).toMatchObject({
      request: { dependsOn: [{ service: "proxy", label: "reads" }] },
    });
    const out = entryFromForm(form, 3);
    expect(out).toEqual({
      ok: true,
      name: "shop",
      request: {
        displayName: "The shop",
        purpose: "Sells things.",
        placement: { stack: "docker-example-01/shop" },
        docs: [{ title: "Runbook", ref: "https://wiki.example.internal/shop" }],
        backup: { expected: "subject", subject: "service:shop" },
        notes: "",
        dependsOn: [],
        household: null,
        expectedVersion: 3,
      },
    });
  });

  it("starts empty for a new service and sends expectedVersion null", () => {
    const form = { ...formFromEntry(null), name: "photos", purpose: "Photos." };
    const out = entryFromForm(form, null);
    expect(out.ok && out.request).toMatchObject({
      displayName: null,
      placement: null,
      backup: null,
      docs: [],
      expectedVersion: null,
    });
  });

  it("reads vmid and host placements and a no-backup expectation with its reason", () => {
    const a = entryFromForm(
      { ...formFromEntry(null), name: "a", placementKind: "vmid", placementValue: "9001" },
      null,
    );
    expect(a.ok && a.request.placement).toEqual({ vmid: 9001 });
    const b = entryFromForm(
      {
        ...formFromEntry(null),
        name: "b",
        placementKind: "host",
        placementValue: "docker-example-01",
        backupKind: "none",
        backupValue: "stateless",
      },
      null,
    );
    expect(b.ok && b.request.placement).toEqual({ host: "docker-example-01" });
    expect(b.ok && b.request.backup).toEqual({ expected: "none", reason: "stateless" });
  });

  it("drops empty document rows and trims text", () => {
    const form = {
      ...formFromEntry(null),
      name: "a",
      displayName: "  ",
      docs: [
        { title: " Runbook ", ref: " https://wiki.example.internal/a " },
        { title: "", ref: "" },
      ],
    };
    const out = entryFromForm(form, null);
    expect(out.ok && out.request.docs).toEqual([
      { title: "Runbook", ref: "https://wiki.example.internal/a" },
    ]);
    expect(out.ok && out.request.displayName).toBeNull();
  });

  it("refuses bad input with a message per field", () => {
    const bad = (over: Partial<ReturnType<typeof formFromEntry>>) =>
      entryFromForm({ ...formFromEntry(null), name: "a", ...over }, null);
    expect(bad({ placementKind: "stack", placementValue: "nostack" })).toMatchObject({
      ok: false,
      errors: { placement: expect.any(String) },
    });
    expect(bad({ placementKind: "vmid", placementValue: "abc" })).toMatchObject({ ok: false });
    expect(bad({ backupKind: "none", backupValue: " " })).toMatchObject({
      ok: false,
      errors: { backup: expect.any(String) },
    });
    expect(bad({ backupKind: "subject", backupValue: "nope" })).toMatchObject({ ok: false });
    expect(bad({ purpose: "x".repeat(501) })).toMatchObject({
      ok: false,
      errors: { purpose: expect.any(String) },
    });
    expect(bad({ docs: [{ title: "T", ref: "" }] })).toMatchObject({
      ok: false,
      errors: { docs: expect.any(String) },
    });
    expect(bad({ name: "Bad Name" })).toMatchObject({
      ok: false,
      errors: { name: expect.any(String) },
    });
  });

  it("validates a name", () => {
    expect(validateServiceName("shop-2")).toBeNull();
    expect(validateServiceName("")).not.toBeNull();
    expect(validateServiceName("Shop")).not.toBeNull();
    expect(validateServiceName("-shop")).not.toBeNull();
  });
});

describe("a conflict answer", () => {
  it("carries the stored entry in the error's details", async () => {
    const current = entry({ version: 4 });
    const response = new Response(
      JSON.stringify({
        error: { code: "catalog.conflict", message: "changed", details: { current } },
      }),
      { status: 409 },
    );
    const read = await readErrorEnvelope(response);
    expect(read.code).toBe("catalog.conflict");
    expect(read.details).toEqual({ current });
    const err = new ApiError("x", 409, "catalog.conflict", read.details);
    expect(err.details).toEqual({ current });
  });
});
