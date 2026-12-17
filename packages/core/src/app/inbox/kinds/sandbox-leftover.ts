// sandbox.leftover (spec 181 D6, ADR-0136): a sandbox the app opened and the adapter could not
// close, found by the reaper or by an operator's Close. It holds compute and, for the Proxmox
// adapter, a container id from the sandbox range. This week: it is bounded by the caps, but it
// should not stay. The action opens the Sandboxes list in Settings, where Close retries it.
import { fingerprintOf, type InboxItem } from "../../../domain/inbox.js";
import type { InboxKind } from "../types.js";

export const SANDBOX_SETTINGS_HREF = "/settings?open=sandbox";

export const sandboxLeftover: InboxKind = {
  id: "sandbox.leftover",
  group: "this-week",
  collect: ({ sandboxStuck, now }) =>
    (sandboxStuck ?? []).map(
      (s): InboxItem => ({
        id: `sandbox.leftover:${s.id}`,
        kind: "sandbox.leftover",
        group: "this-week",
        pill: { family: "Step", state: "failed" },
        title: `A sandbox could not be closed: ${s.purpose}`,
        entity: { kind: "sandbox", id: s.id, name: s.purpose, href: SANDBOX_SETTINGS_HREF },
        since: new Date(s.lastUsedAt),
        sinceWord: "left",
        deadline: null,
        rankReason:
          "This week: a sandbox the app opened is still there after the adapter was asked to close it.",
        fingerprint: fingerprintOf(["sandbox.leftover", s.id, s.closeError]),
        action: { label: "Open the sandboxes", href: SANDBOX_SETTINGS_HREF },
        secondary: null,
        evidence: [
          {
            fact: `The ${s.adapter} adapter could not close it: ${s.closeError ?? "no reason given"}`,
            source: "sandbox",
            at: new Date(s.lastUsedAt) > now ? now : new Date(s.lastUsedAt),
            stale: false,
          },
        ],
        report: { label: "Sandboxes", href: SANDBOX_SETTINGS_HREF },
        note: null,
      }),
    ),
};
