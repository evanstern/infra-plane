// Spec 059 T017/T018: the alert.group evidence body and the Settings Notifications section.
import type { AlertGroupView, NotificationSettingsView } from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { evidenceBodyFor } from "../app/components/inbox/evidence-bodies";
import {
  NotificationsSection,
  NotificationsView,
} from "../app/components/settings/notifications-section";
import { PLAN_ITEM } from "./inbox-fixture";
import { renderSection } from "./settings-harness";

const getNotificationSettings = vi.fn();
const getAlertGroup = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getNotificationSettings: (...a: unknown[]) => getNotificationSettings(...a),
  getAlertGroup: (...a: unknown[]) => getAlertGroup(...a),
}));

beforeEach(() => {
  getNotificationSettings.mockReset();
  getAlertGroup.mockReset();
});
afterEach(cleanup);

const settings: NotificationSettingsView = {
  notifiers: [
    {
      name: "phone",
      kind: "gotify",
      capabilities: { actions: false, priority: true, markdown: true },
      lastDelivery: { outcome: "sent", at: "2026-12-11T11:00:00Z" },
    },
  ],
  routes: [
    {
      name: "critical",
      match: { severity: ["critical"] },
      notifiers: ["phone"],
      sendResolved: true,
      repeatAfter: null,
    },
  ],
  senders: [{ name: "uptime", format: "generic", lastAlertAt: null }],
  detectors: [
    {
      name: "cron-sync",
      kind: "heartbeat",
      entity: "stack:example/sync",
      params: { every: "1h" },
      state: "down",
      since: null,
      reason: "No heartbeat since 10:00",
    },
  ],
  defaults: { groupWindow: "5m", staleAfter: "2h", repeatAfter: "4h", evaluateEvery: "60s" },
};

describe("Settings Notifications", () => {
  it("lists notifiers, routes, senders and detectors", async () => {
    getNotificationSettings.mockResolvedValue(settings);
    await renderSection("notifications", <NotificationsSection csrf="c" />);
    const section = screen.getByTestId("notifications");
    expect(within(section).getByRole("heading", { name: "Notifications" })).toBeTruthy();
    expect(within(section).getByText("phone")).toBeTruthy();
    expect(within(section).getByText("Last delivery sent, ", { exact: false })).toBeTruthy();
    expect(within(section).getByText("critical")).toBeTruthy();
    expect(within(section).getByText("Pushes to 1 notifier.")).toBeTruthy();
    expect(within(section).getByText("uptime")).toBeTruthy();
    expect(within(section).getByText("cron-sync")).toBeTruthy();
    expect(within(section).getByText("No heartbeat since 10:00")).toBeTruthy();
    // What moved is in Details, not on the row.
    expect(within(section).queryByText("markdown", { exact: false })).toBeNull();
    expect(within(section).queryByText("severity critical")).toBeNull();
  });

  it("keeps kind, abilities, matches and the detector's declaration in Details", async () => {
    const user = userEvent.setup();
    getNotificationSettings.mockResolvedValue(settings);
    await renderSection("notifications", <NotificationsSection csrf="c" />);
    await user.click(screen.getByRole("button", { name: "Details of notifier phone" }));
    let dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText("gotify")).toBeTruthy();
    expect(dialog.getByText("priority, markdown", { exact: false })).toBeTruthy();
    await user.click(dialog.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(screen.getByRole("button", { name: "Details of route critical" }));
    dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText("severity critical")).toBeTruthy();
    expect(dialog.getByText("4h")).toBeTruthy();
    await user.click(dialog.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(screen.getByRole("button", { name: "Details of detector cron-sync" }));
    dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText("every 1h")).toBeTruthy();
  });

  it("says it could not be read, and lists nothing, when the feature is absent", async () => {
    getNotificationSettings.mockRejectedValue(new Error("absent"));
    await renderSection("notifications", <NotificationsSection csrf="c" />);
    expect(screen.getByText("Could not be read.")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Notifiers" })).toBeNull();
  });

  it("sends a test through the named notifier and says what happened", async () => {
    const onTest = vi.fn().mockResolvedValue({ outcome: "sent", error: null });
    render(<NotificationsView settings={settings} csrf="tok" onTest={onTest} />);
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Send a test through phone" }));
    expect(onTest).toHaveBeenCalledWith("phone", "tok");
    expect((await screen.findByRole("status")).textContent).toContain("test push was sent");
  });

  it("reports a failed test", async () => {
    const onTest = vi.fn().mockResolvedValue({ outcome: "failed", error: "Unreachable" });
    render(<NotificationsView settings={settings} csrf={null} onTest={onTest} />);
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Send a test through phone" }));
    expect((await screen.findByRole("status")).textContent).toContain("failed (Unreachable)");
  });
});

describe("alert.group evidence body", () => {
  const group: AlertGroupView = {
    id: "g1",
    key: "vm:101",
    entity: "vm:101",
    state: "open",
    severity: "critical",
    openedAt: "2026-12-11T10:00:00Z",
    closedAt: null,
    lastNotifiedAt: null,
    alerts: [
      {
        id: "uptime:a1:1",
        sender: "uptime",
        name: "disk full",
        status: "firing",
        severity: "critical",
        summary: null,
        count: 3,
        firstSeen: "2026-12-11T10:00:00Z",
        lastSeen: "2026-12-11T10:05:00Z",
      },
    ],
    checks: [],
    route: "default",
    deliveries: [{ notifier: "phone", outcome: "sent", at: "2026-12-11T10:00:01Z" }],
  };

  it("is registered for alert.group", () => {
    expect(evidenceBodyFor("alert.group")).not.toBeNull();
  });

  it("lists the alerts and the pushes", async () => {
    getAlertGroup.mockResolvedValue(group);
    const Body = evidenceBodyFor("alert.group");
    if (!Body) throw new Error("no body");
    render(<Body item={{ ...PLAN_ITEM, id: "alert.group:g1", kind: "alert.group" }} />);
    const alerts = await screen.findByRole("list", { name: "Alerts in this group" });
    expect(alerts.textContent).toContain("disk full");
    expect(alerts.textContent).toContain("seen 3 times");
    expect(getAlertGroup).toHaveBeenCalledWith("g1");
    expect(screen.getByRole("list", { name: "Pushes" }).textContent).toContain("phone: sent");
  });
});
