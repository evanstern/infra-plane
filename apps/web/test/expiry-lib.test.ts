// Spec 065 T003: the words and helpers of the Expiry pages.
import type { ExpiryReportView, ExpiryWindowsView } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  daysLeftText,
  formFromWindows,
  itemsFor,
  tunnelsFor,
  windowsFromForm,
} from "../app/lib/expiry";
import { expiryReport, expiryWindows, item, tunnel } from "./expiry-fixtures";

describe("daysLeftText", () => {
  it("counts whole days, and says less than a day under one", () => {
    expect(daysLeftText({ state: "expiring", daysLeft: 5 })).toBe("5 days");
    expect(daysLeftText({ state: "expiring", daysLeft: 1 })).toBe("1 day");
    expect(daysLeftText({ state: "expiring", daysLeft: 0 })).toBe("less than a day");
  });
  it("says how long ago an expired item passed", () => {
    expect(daysLeftText({ state: "expired", daysLeft: -2 })).toBe("expired 2 days ago");
    expect(daysLeftText({ state: "expired", daysLeft: -1 })).toBe("expired 1 day ago");
    expect(daysLeftText({ state: "expired", daysLeft: 0 })).toBe("expired today");
  });
});

describe("entity filters", () => {
  const report: ExpiryReportView = expiryReport({
    items: [item({ id: "a", entity: "vm:9001" }), item({ id: "b", entity: null })],
    tunnels: [tunnel({ id: "t", entity: "vm:9001" }), tunnel({ id: "u", entity: "vm:9002" })],
  });
  it("picks what sits on one entity", () => {
    expect(itemsFor(report, "vm:9001").map((i) => i.id)).toEqual(["a"]);
    expect(tunnelsFor(report, "vm:9001").map((t) => t.id)).toEqual(["t"]);
    expect(itemsFor(report, "vm:1")).toEqual([]);
  });
});

describe("the windows form", () => {
  const view: ExpiryWindowsView = expiryWindows({
    overrides: { domain: { noticeDays: 60 } },
  });
  it("starts from the app's overrides and leaves the rest blank", () => {
    const form = formFromWindows(view);
    expect(form.domain).toEqual({ noticeDays: "60", soonDays: "" });
    expect(form.certificate).toEqual({ noticeDays: "", soonDays: "" });
  });
  it("sends only the fields that have a value", () => {
    const form = formFromWindows(view);
    form.certificate.soonDays = "3";
    const r = windowsFromForm(form, view);
    expect(r).toEqual({
      ok: true,
      windows: { domain: { noticeDays: 60 }, certificate: { soonDays: 3 } },
    });
  });
  it("sends an empty object when every field is blank (clears the overrides)", () => {
    const form = formFromWindows(expiryWindows());
    expect(windowsFromForm(form, expiryWindows())).toEqual({ ok: true, windows: {} });
  });
  it("names a value that is not a whole number of days", () => {
    const form = formFromWindows(view);
    form.domain.noticeDays = "1.5";
    const r = windowsFromForm(form, view);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.problems[0]).toContain("Domain notice days");
  });
  it("refuses a soon window longer than the notice window, using the file value for the other", () => {
    const form = formFromWindows(expiryWindows());
    form.certificate.soonDays = "45";
    const r = windowsFromForm(form, expiryWindows());
    expect(r.ok).toBe(false);
    expect(!r.ok && r.problems[0]).toContain("Certificate");
  });
});
