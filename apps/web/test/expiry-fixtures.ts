// Fixtures for the Expiry pages (spec 065). Placeholder names only.
import type {
  ExpiryEffectiveWindows,
  ExpiryItemView,
  ExpiryReportView,
  ExpiryTunnelView,
  ExpiryWindowsView,
} from "@infra-plane/contracts";

export const READ_AT = "2026-12-11T11:55:00.000Z";

export const item = (over: Partial<ExpiryItemView> = {}): ExpiryItemView => ({
  id: "demo:certificate:wiki.example.internal:443",
  kind: "certificate",
  subject: "wiki.example.internal:443",
  entity: "vm:9001",
  notAfter: "2026-12-17T00:00:00.000Z",
  detail: "CN=wiki.example.internal, issued by Example Internal CA",
  source: "demo",
  state: "expiring",
  daysLeft: 5,
  stale: false,
  error: null,
  readAt: READ_AT,
  ...over,
});

export const tunnel = (over: Partial<ExpiryTunnelView> = {}): ExpiryTunnelView => ({
  id: "demo:tunnel:laptop-example",
  subject: "laptop-example",
  entity: null,
  online: false,
  lastSeen: "2026-12-11T11:10:00.000Z",
  source: "demo",
  state: "down",
  stale: false,
  error: null,
  readAt: READ_AT,
  ...over,
});

const WINDOW = { noticeDays: 30, soonDays: 7 };
export const DEFAULT_WINDOWS: ExpiryEffectiveWindows = {
  certificate: WINDOW,
  domain: WINDOW,
  "vpn-key": WINDOW,
};

export const expiryReport = (over: Partial<ExpiryReportView> = {}): ExpiryReportView => ({
  configured: true,
  readAt: READ_AT,
  items: [
    item({
      id: "demo:certificate:old.example.internal:443",
      subject: "old.example.internal:443",
      entity: null,
      state: "expired",
      daysLeft: -2,
      notAfter: "2026-12-09T00:00:00.000Z",
    }),
    item(),
    item({
      id: "demo:vpn-key:docker-example-01",
      kind: "vpn-key",
      subject: "docker-example-01",
      entity: "service:shop",
      state: "expiring",
      daysLeft: 12,
      notAfter: "2026-12-24T00:00:00.000Z",
    }),
    item({
      id: "demo:domain:example.internal",
      kind: "domain",
      subject: "example.internal",
      entity: null,
      state: "valid",
      daysLeft: 190,
      notAfter: "2027-06-20T00:00:00.000Z",
    }),
  ],
  tunnels: [tunnel()],
  sources: [
    { name: "demo", adapter: "fake", ok: true, error: null, at: READ_AT, lastGoodAt: READ_AT },
  ],
  windows: DEFAULT_WINDOWS,
  tunnelDownAfterMinutes: 30,
  ...over,
});

export const expiryWindows = (over: Partial<ExpiryWindowsView> = {}): ExpiryWindowsView => ({
  configured: true,
  version: null,
  effective: DEFAULT_WINDOWS,
  baseline: DEFAULT_WINDOWS,
  overrides: {},
  sources: {
    certificate: { noticeDays: "default", soonDays: "default" },
    domain: { noticeDays: "default", soonDays: "default" },
    "vpn-key": { noticeDays: "default", soonDays: "default" },
  },
  tunnelDownAfterMinutes: 30,
  updatedAt: null,
  updatedBy: null,
  ...over,
});
