// Fixtures of spec 075: the demo's three findings (major without a pull request, minor with one,
// patch with a model summary) and a source state. Placeholder names only.
import type { ImageSourceState, ImageUpdatesResponse, ImageUpdateView } from "../app/lib/api";

const HOST = "docker-example-01";

export const finding = (over: Partial<ImageUpdateView> = {}): ImageUpdateView => ({
  id: "registry.example.internal/shop/web@5.0.0",
  sourceIds: ["demo"],
  image: "registry.example.internal/shop/web",
  current: "4.2.0",
  candidate: "5.0.0",
  updateType: "major",
  uses: [{ host: HOST, stack: "shop", unit: "web", file: "shop/compose.yaml", line: 3 }],
  notes: {
    text: "## 5.0.0\n- Breaking: the /v1 API is removed.",
    url: "https://notes.example.internal/shop/web/releases/5.0.0",
  },
  proposal: null,
  firstSeen: "2026-12-12T08:00:00.000Z",
  lastSeen: "2026-12-12T08:00:00.000Z",
  summary: {
    text: "Breaking: the /v1 API is removed.\nSecurity: fixes a session fixation issue.",
    model: "fake",
    notesHash: "abc",
    at: "2026-12-12T08:00:00.000Z",
  },
  stale: false,
  needsCare: false,
  canBump: true,
  absorbedBy: null,
  ...over,
});

export const MAJOR = finding();
export const MINOR = finding({
  id: "registry.example.internal/mirror/caddy@2.8",
  image: "registry.example.internal/mirror/caddy",
  current: "2.7",
  candidate: "2.8",
  updateType: "minor",
  uses: [{ host: HOST, stack: "proxy", unit: "edge", file: "proxy/compose.yaml", line: 3 }],
  notes: { text: null, url: "https://notes.example.internal/mirror/caddy/releases/2.8" },
  proposal: {
    kind: "pull-request",
    repo: "owner/repo",
    number: 12,
    url: "https://forge.example.internal/owner/repo/pull/12",
    state: "open",
  },
  summary: null,
  canBump: false,
});
export const PATCH = finding({
  id: "registry.example.internal/shop/worker@4.2.1",
  image: "registry.example.internal/shop/worker",
  current: "4.2.0",
  candidate: "4.2.1",
  updateType: "patch",
  uses: [{ host: HOST, stack: "shop", unit: "worker", file: "shop/compose.yaml", line: 5 }],
  notes: { text: "## 4.2.1\n- Fixes a crash when a job has no payload.", url: null },
  summary: null,
});

export const source = (over: Partial<ImageSourceState> = {}): ImageSourceState => ({
  id: "demo",
  adapter: "fake",
  state: "ok",
  error: null,
  findings: 3,
  notChecked: [],
  notComparable: 0,
  stale: false,
  ...over,
});

export const updates = (over: Partial<ImageUpdatesResponse> = {}): ImageUpdatesResponse => ({
  findings: [MAJOR, MINOR, PATCH],
  sources: [source()],
  lastCheck: { id: "image-update-check:1", at: "2026-12-12T08:00:00.000Z" },
  ...over,
});
