// Spec 123 T005: the Audit page's "Export spans" downloads the rows the current filters show and
// says how many rows came, and whether the cap stopped it. The api module is mocked.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AuditPage from "../app/routes/audit";

const downloadAuditSpans = vi.fn();
const listAudit = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  downloadAuditSpans: (...a: unknown[]) => downloadAuditSpans(...a),
  listAudit: (...a: unknown[]) => listAudit(...a),
}));
vi.mock("../app/components/vm-actions", () => ({ useCsrf: () => "tok-1" }));

const created: string[] = [];
beforeEach(() => {
  downloadAuditSpans.mockReset();
  listAudit.mockReset();
  created.length = 0;
  URL.createObjectURL = vi.fn((b: Blob) => {
    created.push(String(b.size));
    return "blob:test";
  });
  URL.revokeObjectURL = vi.fn();
  HTMLAnchorElement.prototype.click = vi.fn();
});
afterEach(cleanup);

const page = () =>
  render(
    <AuditPage
      loaderData={{ entries: [], nextCursor: null } as never}
      params={{}}
      matches={[] as never}
    />,
  );

describe("Export spans", () => {
  it("downloads for the applied filters and says how many rows it exported", async () => {
    const user = userEvent.setup();
    listAudit.mockResolvedValue({ entries: [], nextCursor: null });
    downloadAuditSpans.mockResolvedValue({
      text: '{"resourceSpans":[]}',
      rows: 12,
      limit: 10000,
      truncated: false,
      nextToSeq: null,
    });
    page();
    await user.click(screen.getByLabelText("Actor"));
    await user.paste("system");
    await user.click(screen.getByRole("button", { name: "Filter" }));
    await waitFor(() => expect(listAudit).toHaveBeenCalled());
    await user.click(screen.getByRole("button", { name: "Export spans" }));
    await waitFor(() => expect(downloadAuditSpans).toHaveBeenCalledTimes(1));
    expect(downloadAuditSpans).toHaveBeenCalledWith(
      expect.objectContaining({ actor: "system", kind: "change" }),
    );
    expect(await screen.findByText(/Exported 12 rows as spans \(limit 10000 rows/)).toBeTruthy();
    expect(created).toEqual(["20"]);
  });

  it("shows the cap when the server stopped short", async () => {
    const user = userEvent.setup();
    downloadAuditSpans.mockResolvedValue({
      text: "{}",
      rows: 10000,
      limit: 10000,
      truncated: true,
      nextToSeq: 777,
    });
    page();
    await user.click(screen.getByRole("button", { name: "Export spans" }));
    expect(await screen.findByText(/the newest 10000 of this range/)).toBeTruthy();
    expect(screen.getByText(/entry #777 and below/)).toBeTruthy();
  });

  it("shows a failed export", async () => {
    const user = userEvent.setup();
    downloadAuditSpans.mockRejectedValue(new Error("Request failed (403)"));
    page();
    await user.click(screen.getByRole("button", { name: "Export spans" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
  });
});
