// Spec 123 T005: Settings > Audit export, and the Audit page's "Export spans". The api module's
// audit export calls are mocked; nothing else is. Long values are pasted, not typed.
import type { AuditExportView } from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuditExportSection } from "../app/components/settings/audit-export-section";
import { ApiError } from "../app/lib/api";
import { fieldsFromForm, formFromView } from "../app/lib/audit-export";
import { renderSection } from "./settings-harness";

const getAuditExport = vi.fn();
const putAuditExport = vi.fn();
const resetAuditExport = vi.fn();
const downloadAuditSpans = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getAuditExport: (...a: unknown[]) => getAuditExport(...a),
  putAuditExport: (...a: unknown[]) => putAuditExport(...a),
  resetAuditExport: (...a: unknown[]) => resetAuditExport(...a),
  downloadAuditSpans: (...a: unknown[]) => downloadAuditSpans(...a),
}));

beforeEach(() => {
  for (const m of [getAuditExport, putAuditExport, resetAuditExport, downloadAuditSpans]) {
    m.mockReset();
  }
});
afterEach(cleanup);

const off: AuditExportView = {
  status: "off",
  origin: "none",
  enabled: false,
  adapter: null,
  endpoint: null,
  headers: [],
  serviceName: "infra-plane",
  intervalSec: 60,
  settleSec: 120,
  batchRows: 500,
  backfill: false,
  content: "off",
  problems: [],
  state: {
    cursorSeq: null,
    lastPushAt: null,
    exportedRows: 0,
    lastError: null,
    lastErrorAt: null,
    lastRunAt: null,
  },
  recordVersion: null,
  overrides: {},
  semconvVersion: "1.37.0",
  downloadMaxRows: 10000,
};

const fileView: AuditExportView = {
  ...off,
  status: "ok",
  origin: "file",
  enabled: true,
  adapter: "otlp-http",
  endpoint: "https://collector.example.internal:4318",
  headers: [
    { name: "Authorization", reference: "env:AUDIT_EXPORT_TOKEN", set: true },
    { name: "X-Scope", reference: "file:/run/secrets/scope", set: false },
  ],
  state: {
    cursorSeq: 41,
    lastPushAt: "2026-12-12T12:00:00.000Z",
    exportedRows: 42,
    lastError: null,
    lastErrorAt: null,
    lastRunAt: "2026-12-12T12:00:30.000Z",
  },
};

const appView: AuditExportView = {
  ...fileView,
  origin: "app",
  status: "error",
  recordVersion: 2,
  overrides: { intervalSec: 300 },
  intervalSec: 300,
  state: {
    ...fileView.state,
    lastError: "the collector answered 503",
    lastErrorAt: "2026-12-12T12:01:00.000Z",
  },
};

async function show(v: AuditExportView) {
  getAuditExport.mockResolvedValue(v);
  await renderSection("audit-export", <AuditExportSection csrf="tok-1" />);
}

describe("the card", () => {
  it("shows the cursor, the last push, the endpoint and each header by reference, never a value", async () => {
    await show(fileView);
    expect(screen.getByText("entry #41")).toBeTruthy();
    expect(screen.getByText("2026-12-12 12:00:00Z")).toBeTruthy();
    expect(screen.getByText("https://collector.example.internal:4318")).toBeTruthy();
    expect(screen.getByText("env:AUDIT_EXPORT_TOKEN")).toBeTruthy();
    expect(screen.getByText("file:/run/secrets/scope")).toBeTruthy();
    expect(screen.getByText("set")).toBeTruthy();
    expect(screen.getByText("missing")).toBeTruthy();
    expect(screen.getByText(/conventions 1\.37\.0/)).toBeTruthy();
    expect(screen.getByText(/not exported/)).toBeTruthy();
  });

  it("shows the last error", async () => {
    await show(appView);
    expect(screen.getByText(/the collector answered 503/)).toBeTruthy();
    expect(screen.getByText(/last push failed/)).toBeTruthy();
  });

  it("says when it is not set up, and offers to set it up", async () => {
    await show(off);
    expect(screen.getByText("not set up")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Set up audit export" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Reset/ })).toBeNull();
  });

  it("says when the settings could not be loaded", async () => {
    getAuditExport.mockRejectedValue(new Error("down"));
    render(<AuditExportSection csrf="tok-1" />);
    expect(await screen.findByText("Audit export could not be loaded.")).toBeTruthy();
  });
});

describe("the form", () => {
  it("checks the fields in the browser and sends nothing", async () => {
    const user = userEvent.setup();
    await show(off);
    await user.click(screen.getByRole("button", { name: "Set up audit export" }));
    await user.click(screen.getByRole("button", { name: "Save audit export" }));
    expect(screen.getByText(/An endpoint is required/)).toBeTruthy();
    expect(putAuditExport).not.toHaveBeenCalled();
  });

  it("creates the settings with a header by reference and a null version", async () => {
    const user = userEvent.setup();
    await show(off);
    putAuditExport.mockResolvedValue(fileView);
    await user.click(screen.getByRole("button", { name: "Set up audit export" }));
    await user.click(screen.getByLabelText("Endpoint"));
    await user.paste("https://collector.example.internal:4318");
    await user.click(screen.getByRole("button", { name: "Add header" }));
    await user.click(screen.getByLabelText("Header name"));
    await user.paste("Authorization");
    await user.click(screen.getByLabelText("Variable name"));
    await user.paste("AUDIT_EXPORT_TOKEN");
    await user.click(screen.getByLabelText("Text before"));
    await user.paste("Bearer ");
    await user.click(screen.getByRole("button", { name: "Save audit export" }));
    await waitFor(() => expect(putAuditExport).toHaveBeenCalledTimes(1));
    const [fields, version, csrf] = putAuditExport.mock.calls[0] as [
      Record<string, unknown>,
      unknown,
      unknown,
    ];
    expect(version).toBeNull();
    expect(csrf).toBe("tok-1");
    expect(fields).toMatchObject({
      adapter: "otlp-http",
      endpoint: "https://collector.example.internal:4318",
      headers: [{ name: "Authorization", env: "AUDIT_EXPORT_TOKEN", prefix: "Bearer " }],
    });
    expect(JSON.stringify(fields)).not.toContain("value");
    await waitFor(() => expect(getAuditExport).toHaveBeenCalledTimes(2));
  });

  it("keeps the form open with the edits on a conflict, and Reload refetches", async () => {
    const user = userEvent.setup();
    await show(appView);
    putAuditExport.mockRejectedValue(new ApiError("conflict", 409, "audit_export.conflict"));
    await user.click(screen.getByRole("button", { name: "Edit" }));
    const interval = screen.getByLabelText("Push every (seconds)");
    await user.clear(interval);
    await user.click(interval);
    await user.paste("900");
    await user.click(screen.getByRole("button", { name: "Save audit export" }));
    expect(await screen.findByText("Someone changed these settings; reload")).toBeTruthy();
    expect((screen.getByLabelText("Push every (seconds)") as HTMLInputElement).value).toBe("900");
    expect(putAuditExport).toHaveBeenCalledWith(
      expect.objectContaining({ intervalSec: 900 }),
      2,
      "tok-1",
    );
    await user.click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(getAuditExport).toHaveBeenCalledTimes(2));
  });
});

describe("row actions", () => {
  it("turns the push off by sending the app's overrides with enabled false", async () => {
    const user = userEvent.setup();
    await show(appView);
    putAuditExport.mockResolvedValue({ ...appView, enabled: false });
    await user.click(screen.getByRole("button", { name: "Turn push off" }));
    await waitFor(() =>
      expect(putAuditExport).toHaveBeenCalledWith({ intervalSec: 300, enabled: false }, 2, "tok-1"),
    );
  });

  it("resets after a confirm that names what is dropped", async () => {
    const user = userEvent.setup();
    await show(appView);
    resetAuditExport.mockResolvedValue({ removed: { intervalSec: 300 }, settings: fileView });
    await user.click(screen.getByRole("button", { name: "Reset to file values" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/intervalSec/)).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Reset settings" }));
    await waitFor(() => expect(resetAuditExport).toHaveBeenCalledWith(2, "tok-1"));
  });
});

describe("form helpers", () => {
  it("send only what the editor changed, over the record's own overrides", () => {
    const form = { ...formFromView(appView), settleSec: "30" };
    const r = fieldsFromForm(form, appView);
    expect(r).toEqual({ ok: true, fields: { intervalSec: 300, settleSec: 30 } });
  });

  it("refuse a header with no reference", () => {
    const form = {
      ...formFromView(off),
      endpoint: "https://c.example.internal",
      headers: [{ name: "Authorization", kind: "env" as const, reference: "", prefix: "" }],
    };
    const r = fieldsFromForm(form, off);
    expect(r.ok).toBe(false);
  });
});
