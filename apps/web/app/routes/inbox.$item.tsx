import type { AlertSeverity } from "@infra-plane/contracts";
import { formatTime } from "@infra-plane/ui/lib/format";
import { ArrowLeft } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import type { Disposition } from "~/components/inbox/disposition-form";
import { EvidenceView } from "~/components/inbox/evidence-view";
import { useInboxOutlet } from "~/components/inbox/outlet-context";
import { SignInCard } from "~/components/sign-in-card";
import { useCsrf } from "~/components/vm-actions";
import { canInvestigate } from "~/lib/agents";
import {
  ApiError,
  declareIncident,
  dismissInboxItem,
  getInboxItem,
  hasInvestigatorRuntime,
  type InboxItemResponse,
  isSignedOut,
  loadSignedIn,
  snoozeInboxItem,
  undoInboxItem,
} from "~/lib/api";
import { incidentPagePath } from "~/lib/incidents";
import { inboxItemView } from "~/lib/views";
import type { Route } from "./+types/inbox.$item";

export const handle = { view: inboxItemView, assist: "inbox.item" as const };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Inbox item - infra-plane" }];
}

/** The item is not in the Inbox any more: it was resolved elsewhere, or never existed. */
const MISSING = { missing: true } as const;

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(async () => {
    try {
      const res = await getInboxItem(params.item);
      // Only the alert kinds offer Investigate, so only they look for an investigator runtime.
      const hasInvestigator = canInvestigate(res.item.kind) && (await hasInvestigatorRuntime());
      return { ...res, hasInvestigator };
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return MISSING;
      throw e;
    }
  });
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

function BackLink({ children }: { children: string }) {
  return (
    <Link
      to="/inbox"
      className="inline-flex items-center gap-1 text-sm text-fg-accent underline-offset-2 hover:underline"
    >
      <ArrowLeft aria-hidden className="size-4" />
      {children}
    </Link>
  );
}

export default function InboxItemPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  if ("missing" in loaderData) {
    return (
      <section className="grid gap-3">
        <p>This item is no longer in the Inbox: it was resolved, or it never existed.</p>
        <p>
          <BackLink>Back to the Inbox</BackLink>
        </p>
      </section>
    );
  }
  return <ItemView loaderData={loaderData} />;
}

function ItemView({
  loaderData,
}: {
  loaderData: InboxItemResponse & { hasInvestigator: boolean };
}) {
  const csrf = useCsrf();
  const outlet = useInboxOutlet();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [current, setCurrent] = useState<InboxItemResponse>(loaderData);

  useEffect(() => {
    setCurrent(loaderData);
  }, [loaderData]);

  const { item } = current;

  async function dispose(d: Disposition) {
    if (d.kind === "snooze") {
      await snoozeInboxItem(item.id, { reason: d.reason, until: d.until }, csrf);
      outlet.notify({
        text: `Snoozed "${item.title}" until ${formatTime(d.until)}.`,
        undoId: item.id,
      });
    } else {
      await dismissInboxItem(item.id, { reason: d.reason }, csrf);
      outlet.notify({ text: `Dismissed "${item.title}".`, undoId: item.id });
    }
    await outlet.refresh();
    await navigate("/inbox");
  }

  async function declare(input: { title: string; severity: AlertSeverity }) {
    const incident = await declareIncident({ ...input, from: item.id }, csrf);
    await outlet.refresh();
    await navigate(incidentPagePath(incident.id));
  }

  async function undo() {
    setCurrent(await undoInboxItem(item.id, csrf));
    outlet.notify(null);
    await outlet.refresh();
  }

  return (
    <div className="grid gap-3">
      <div className="tree:hidden">
        <BackLink>Back to the list</BackLink>
      </div>
      <EvidenceView
        item={item}
        disposition={current.disposition}
        nowMs={Date.now()}
        hasInvestigator={loaderData.hasInvestigator}
        onDispose={dispose}
        onUndo={undo}
        onDeclare={declare}
        declareOnArrival={params.get("declare") === "incident"}
      />
    </div>
  );
}
