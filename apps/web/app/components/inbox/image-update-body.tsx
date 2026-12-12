// The evidence body of image.update (spec 075): the tags, the update type, the stacks, the changelog
// summary (marked as the model's, with the notes it came from) and the pull request that carries
// the update. The item id carries the update (`image.update:<image>@<candidate>`); the finding comes
// from the Updates read. Names, tags and notes only; no credential is in the data.
import { Badge } from "@infra-plane/ui/components/ui/badge";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { ProposalLink, StackLinks, UpdateSummary } from "~/components/image-updates/update-parts";
import { getImageUpdate, type ImageUpdateView, type InboxItem } from "~/lib/api";
import { typeWord, updatePath } from "~/lib/image-updates";

export function ImageUpdateBody({ item }: { item: InboxItem }) {
  const id = item.id.slice(item.kind.length + 1);
  const [update, setUpdate] = useState<ImageUpdateView | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    getImageUpdate(id).then(
      (u) => {
        if (!cancelled) setUpdate(u);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (failed) {
    return <p className="text-sm text-muted-foreground">The update could not be read.</p>;
  }
  if (update === undefined) return <p className="text-sm text-muted-foreground">Loading...</p>;
  if (update === null) {
    return (
      <p className="text-sm text-muted-foreground">
        The update is no longer reported, so there is nothing more to show.
      </p>
    );
  }
  return (
    <section data-slot="image-update-body" className="space-y-3">
      <h3 className="text-sm font-semibold">What changes</h3>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Image</dt>
        <dd className="mono">{update.image}</dd>
        <dt className="text-muted-foreground">Tags</dt>
        <dd className="mono">
          {update.current} → {update.candidate}
        </dd>
        <dt className="text-muted-foreground">Type</dt>
        <dd>
          <Badge variant="outline">{typeWord(update)}</Badge>
        </dd>
        <dt className="text-muted-foreground">Stacks</dt>
        <dd>
          <StackLinks update={update} />
        </dd>
        <dt className="text-muted-foreground">Sources</dt>
        <dd className="mono">{update.sourceIds.join(", ")}</dd>
      </dl>
      <UpdateSummary update={update} />
      <ProposalLink update={update} />
      <p className="text-sm">
        <Link to={updatePath(update.id)} className="underline underline-offset-2">
          Open on the Updates page
        </Link>
      </p>
    </section>
  );
}
