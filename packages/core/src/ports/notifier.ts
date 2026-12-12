// Notifier port (ADR-0030, spec 059): sends one neutral push to a configured notifier. Gotify is
// the first adapter; ntfy is the natural second. The only outward effect of the alerts feature.
// Adapters throw only PortError with codes Unreachable | Forbidden | Invalid, and never put a
// credential in a message.

export interface NotifierCapabilities {
  /** The notifier can show action buttons ("Open", "Snooze 1 h"), which are links. */
  readonly actions: boolean;
  /** The notifier has a priority or urgency level. */
  readonly priority: boolean;
  /** The body is rendered as markdown. */
  readonly markdown: boolean;
}

export interface Notification {
  readonly title: string;
  readonly body: string;
  readonly severity: "critical" | "warning" | "info";
  /** The link to the item's evidence view. */
  readonly url: string;
  /** True for a "resolved" push. */
  readonly resolved: boolean;
  /** Link buttons; only shown when `capabilities().actions`. */
  readonly actions: readonly { readonly label: string; readonly url: string }[];
  readonly groupId: string;
}

export interface NotifierPort {
  /** The notifier name from configuration. */
  readonly name: string;
  /** "gotify" | "fake" | later others. */
  readonly kind: string;
  capabilities(): NotifierCapabilities;
  /** A `deadline` already past throws Unreachable. */
  send(n: Notification, deadline: Date): Promise<{ providerId: string | null }>;
}
