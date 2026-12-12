import { useEffect, useState } from "react";
import { useRevalidator, useSearchParams } from "react-router";
import {
  Filters,
  SourcesSection,
  UpdatesByStack,
} from "~/components/image-updates/updates-sections";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import { getImageUpdates, type ImageUpdatesResponse, isSignedOut, loadSignedIn } from "~/lib/api";
import { filterUpdates, NO_SOURCE_HINT, type UpdateFilter } from "~/lib/image-updates";
import { useNowMs } from "~/lib/use-now";
import { updatesView } from "~/lib/views";
import type { Route } from "./+types/updates";

export const handle = { view: updatesView };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Updates - infra-plane" }];
}

// The Updates page (spec 075 US4): every available image update by stack, with each source's state
// and the last read. Reached from an Inbox item and the stack page; it is not a top bar section.
export async function clientLoader() {
  return loadSignedIn(() => getImageUpdates());
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Updates</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function UpdatesPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <UpdatesView response={loaderData} />;
}

function UpdatesView({ response }: { response: ImageUpdatesResponse }) {
  const nowMs = useNowMs() || Date.now();
  const revalidator = useRevalidator();
  const [params] = useSearchParams();
  const selected = params.get("update");
  const [filter, setFilter] = useState<UpdateFilter>({ type: "", source: "" });
  // The Inbox item's action names an update: bring its card into view.
  useEffect(() => {
    if (selected === null) return;
    document
      .querySelector('[data-slot="update-card"][aria-current="true"]')
      ?.scrollIntoView?.({ block: "center" });
  }, [selected]);

  const shown = filterUpdates(response.findings, filter);
  return (
    <section className="space-y-6">
      <TreeButton />
      <h1 className="text-2xl font-semibold">Updates</h1>
      <p className="text-sm text-muted-foreground">
        Available image updates. Release notes and summaries are third-party or model text, shown as
        text only; each summary links the notes it was made from.
      </p>
      {response.sources.length === 0 ? (
        <p className="text-sm text-muted-foreground">{NO_SOURCE_HINT}</p>
      ) : (
        <>
          <SourcesSection response={response} nowMs={nowMs} />
          <Filters filter={filter} sources={response.sources} onChange={setFilter} />
          {shown.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {response.findings.length === 0
                ? "No source reports an update."
                : "No update matches the filters."}
            </p>
          ) : (
            <UpdatesByStack
              findings={shown}
              selected={selected}
              onOpened={() => void revalidator.revalidate()}
            />
          )}
        </>
      )}
    </section>
  );
}
