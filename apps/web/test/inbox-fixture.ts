// A stateful fake of the Inbox API for the web tests (spec 034): GET /api/inbox, /quiet, /:item
// and POST snooze, dismiss and undo. Responses are built to the contract schemas, so the real
// client parses them. Not a test file itself.
import type {
  ActiveDispositionView,
  InboxItemView,
  InboxListView,
  InboxQuietView,
} from "@infra-plane/contracts";
import { planReboot } from "@infra-plane/ui/lib/fixtures";

export const NOW = new Date("2026-12-11T12:00:00.000Z");
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();

export const PLAN_ITEM: InboxItemView = {
  id: "plan.pending:urn:example:plan:p1",
  kind: "plan.pending",
  group: "cannot-wait",
  pill: { family: "Plan", state: "pending" },
  title: "Reboot demo-web needs approval",
  entity: { kind: "vm", id: "9001", name: "demo-web", href: "/estate/vms/9001" },
  since: minutesAgo(75),
  sinceWord: "waiting",
  deadline: minutesAgo(-30),
  rankReason: "Cannot wait: a plan is waiting for approval and expires at 12:30.",
  fingerprint: "fp-plan",
  action: { label: "Review and approve", href: "/plans/urn%3Aexample%3Aplan%3Ap1" },
  secondary: null,
  evidence: [
    { fact: "Plan vm.reboot is pending", source: "plans", at: minutesAgo(75), stale: false },
  ],
  report: { label: "Plans", href: "/plans" },
  note: null,
};

/** The plan PLAN_ITEM names, as the plan endpoint serves it. */
export const PLAN_ID = "urn:example:plan:p1";
export const planDetailOf = (over: Record<string, unknown> = {}) => ({
  ...planReboot,
  id: PLAN_ID,
  version: 1,
  status: "pending",
  expiresAt: "2026-12-11T12:30:00.000Z",
  ...over,
});

/** The item an approved plan that has not run becomes (spec 149). */
export const APPROVED_ITEM: InboxItemView = {
  ...PLAN_ITEM,
  id: `plan.approved-not-run:${PLAN_ID}`,
  kind: "plan.approved-not-run",
  pill: { family: "Plan", state: "approved" },
  title: "Approved, not run: Reboot demo-web",
  sinceWord: "approved, not run yet",
  rankReason: "Cannot wait: a plan was approved and has not run, and the approval lapses at 12:30.",
  fingerprint: "fp-approved",
  action: { label: "Run it", href: "/plans/urn%3Aexample%3Aplan%3Ap1" },
};

export const FAILED_ITEM: InboxItemView = {
  id: "backup.verification-failed:vm:9002",
  kind: "backup.verification-failed",
  group: "cannot-wait",
  pill: { family: "Backup flag", state: "verification-failed" },
  title: "Newest backup of demo-db failed verification",
  entity: { kind: "vm", id: "9002", name: "demo-db", href: "/estate/vms/9002" },
  since: minutesAgo(360),
  sinceWord: "failed verification",
  deadline: null,
  rankReason: "Cannot wait: the newest backup of demo-db cannot be restored from.",
  fingerprint: "fp-failed",
  action: { label: "Back up now", href: "/estate/vms/9002/backups" },
  secondary: null,
  evidence: [
    {
      fact: "Verification failed on the newest backup",
      source: "backups: archive-example-01",
      at: minutesAgo(360),
      stale: false,
    },
    {
      fact: "Archive read is old",
      source: "backups: archive-example-01",
      at: minutesAgo(2000),
      stale: true,
    },
  ],
  report: { label: "Backups report", href: "/estate/reports/backups" },
  note: "Adding a backup job needs a plan kind that does not exist yet.",
};

export const NO_BACKUP_ITEM: InboxItemView = {
  id: "backup.no-backup:vm:9004",
  kind: "backup.no-backup",
  group: "this-week",
  pill: { family: "Backup flag", state: "no-backup" },
  title: "demo-cache has no backup",
  entity: { kind: "vm", id: "9004", name: "demo-cache", href: "/estate/vms/9004" },
  since: minutesAgo(4000),
  sinceWord: "since found",
  deadline: null,
  rankReason: "This week: demo-cache has never been backed up.",
  fingerprint: "fp-none",
  action: { label: "Open the Backups tab", href: "/estate/vms/9004/backups" },
  secondary: null,
  evidence: [{ fact: "No backup recorded", source: "backups", at: minutesAgo(4000), stale: false }],
  report: { label: "Backups report", href: "/estate/reports/backups" },
  note: null,
};

/** No known start (never proved) and an id with a slash, to prove ids are encoded. */
export const UNPROVEN_ITEM: InboxItemView = {
  id: "backup.unproven:service:db/main",
  kind: "backup.unproven",
  group: "this-week",
  pill: { family: "Backup flag", state: "unproven" },
  title: "db/main: no restore proof",
  entity: { kind: "service", id: "db/main", name: "db/main", href: "/estate/reports/backups/x" },
  since: null,
  sinceWord: "never proved",
  deadline: null,
  rankReason: "This week: no restore test of db/main has passed.",
  fingerprint: "fp-unproven",
  action: {
    label: "Record a restore proof",
    href: "/estate/reports/backups/service%3Adb%2Fmain#restore-proof",
  },
  secondary: null,
  evidence: [
    {
      fact: "No passed restore proof recorded",
      source: "restore proofs",
      at: minutesAgo(10),
      stale: false,
    },
  ],
  report: { label: "Backups report", href: "/estate/reports/backups" },
  note: null,
};

export const ALL_ITEMS = [PLAN_ITEM, FAILED_ITEM, NO_BACKUP_ITEM, UNPROVEN_ITEM];

export const QUIET: InboxQuietView = {
  lines: [
    {
      pill: { family: "Verification", state: "verified" },
      count: 8,
      text: "8 of 11 backup subjects: newest backup verified",
      href: "/estate/reports/backups",
    },
    {
      pill: { family: "Plan", state: "applied" },
      count: 0,
      text: "No plan waiting",
      href: "/plans",
    },
  ],
  sources: [
    {
      name: "hypervisor",
      kind: "hypervisor",
      reads: "inventory",
      label: "Proxmox: VMs",
      check: "up",
      lastReadAt: minutesAgo(1),
      reason: null,
    },
    {
      name: "archive-example-01",
      kind: "archive",
      reads: "backups",
      label: "Backup archive: archive-example-01",
      check: "down",
      lastReadAt: minutesAgo(500),
      reason: "connection refused",
    },
    {
      name: "archive-example-02",
      kind: "archive",
      reads: "backups",
      label: "Backup archive: archive-example-02",
      check: "silent",
      lastReadAt: null,
      reason: null,
    },
  ],
  reporting: { up: 1, total: 3 },
  rule: "Items are grouped by what they are, then the oldest comes first. Nothing moves up by itself.",
};

const GROUPS = ["cannot-wait", "this-week", "when-you-can"] as const;

export interface FakeInbox {
  fetch: typeof fetch;
  /** Every request made: method, decoded-once path as sent, and parsed JSON body. */
  calls: { method: string; url: string; body: unknown; csrf: string | null }[];
  items: InboxItemView[];
  dispositions: Map<string, ActiveDispositionView>;
  quiet: InboxQuietView;
  /** The plan PLAN_ITEM names; the plan endpoints change it and the list follows (spec 149). */
  plan: ReturnType<typeof planDetailOf>;
}

const nowIso = () => NOW.toISOString();

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const notFound = () => json({ error: { code: "not-found", message: "no such inbox item" } }, 404);

export function createFakeInbox(initial: readonly InboxItemView[] = ALL_ITEMS): FakeInbox {
  const state: FakeInbox = {
    calls: [],
    items: [...initial],
    dispositions: new Map(),
    quiet: QUIET,
    plan: planDetailOf(),
    fetch: undefined as unknown as typeof fetch,
  };
  const operator = {
    kind: "operator",
    subject: "demo-operator",
    issuer: "https://issuer.example.internal",
  } as const;
  const detail = (id: string) => {
    const item = state.items.find((i) => i.id === id);
    return item ? { item, disposition: state.dispositions.get(id) ?? null } : null;
  };
  const list = (): InboxListView => {
    const shown = state.items.filter((i) => !state.dispositions.has(i.id));
    const hidden = (kind: "snooze" | "dismiss") =>
      state.items.flatMap((item) => {
        const disposition = state.dispositions.get(item.id);
        return disposition?.kind === kind ? [{ item, disposition }] : [];
      });
    const groups = GROUPS.map((group) => ({
      group,
      items: shown.filter((i) => i.group === group),
    }));
    return {
      groups,
      counts: {
        total: shown.length,
        "cannot-wait": groups[0]?.items.length ?? 0,
        "this-week": groups[1]?.items.length ?? 0,
        "when-you-can": groups[2]?.items.length ?? 0,
      },
      hidden: {
        snoozed: hidden("snooze"),
        dismissed: hidden("dismiss"),
        dismissedThisWeek: hidden("dismiss").length,
      },
    };
  };

  state.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    // The panel's profile read (spec 042) is not an Inbox call.
    if (url.startsWith("/api/assist/")) return new Response("no", { status: 404 });
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    state.calls.push({ method, url, body, csrf: new Headers(init?.headers).get("x-csrf-token") });
    // The plan endpoints: a decision or a run changes the plan, and the Inbox derives its items
    // from the plan, so the list follows: pending item, approved-not-run item, none.
    const planRoute = url.match(/^\/api\/plans\/([^/]+)(?:\/(approve|reject|apply))?$/);
    if (planRoute) {
      const verb = planRoute[2];
      const swap = (to: InboxItemView | null) => {
        state.items = state.items.filter((i) => i.id !== PLAN_ITEM.id && i.id !== APPROVED_ITEM.id);
        if (to) state.items.unshift(to);
      };
      if (verb === "approve") {
        state.plan = planDetailOf({
          status: "approved",
          version: 2,
          approvalId: "approval-1",
          approval: {
            id: "approval-1",
            version: 1,
            createdAt: nowIso(),
            planId: PLAN_ID,
            decision: "approve",
            operator: { subject: "s", issuer: "i", displayName: "demo-operator" },
            planVersion: 1,
            decidedAt: nowIso(),
          },
        });
        swap(APPROVED_ITEM);
      } else if (verb === "reject") {
        state.plan = planDetailOf({ status: "rejected", version: 2 });
        swap(null);
      } else if (verb === "apply") {
        state.plan = planDetailOf({
          ...state.plan,
          status: "applied",
          outcome: "succeeded",
          outcomeMessage: "The VM restarted.",
        });
        swap(null);
      }
      return json(state.plan);
    }
    const path = url.replace(/^\/api\/inbox\/?/, "");
    if (method === "GET" && path === "") return json(list());
    if (method === "GET" && path === "quiet") return json(state.quiet);
    const [rawId, verb] = path.split(/\/(snooze|dismiss|undo)$/);
    const id = decodeURIComponent(rawId ?? "");
    if (method === "GET") {
      const d = detail(id);
      return d ? json(d) : notFound();
    }
    if (!detail(id)) return notFound();
    const at = NOW.toISOString();
    if (verb === "snooze") {
      state.dispositions.set(id, {
        kind: "snooze",
        reason: body.reason,
        until: body.until,
        at,
        actor: operator,
      });
    } else if (verb === "dismiss") {
      state.dispositions.set(id, {
        kind: "dismiss",
        reason: body.reason,
        until: null,
        at,
        actor: operator,
      });
    } else if (verb === "undo") {
      state.dispositions.delete(id);
    }
    return json(detail(id));
  }) as typeof fetch;
  return state;
}
