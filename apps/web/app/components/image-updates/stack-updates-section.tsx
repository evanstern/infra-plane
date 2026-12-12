// The stack page's "Updates" section (spec 075 US4): the image updates pending for this stack, each
// with its tags and next action, and a link to the Updates page. Left out where no source is
// configured; says so when the stack has none pending.
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { Link } from "react-router";
import type { ImageUpdateView } from "~/lib/api";
import { typeWord, updatePath } from "~/lib/image-updates";
import { ProposalLink } from "./update-parts";

export function StackUpdatesSection({ updates }: { updates: readonly ImageUpdateView[] }) {
  return (
    <Card data-slot="stack-updates">
      <CardHeader>
        <CardTitle>
          <h2>Updates</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {updates.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No image update is pending for this stack.
          </p>
        ) : (
          <ul aria-label="Pending image updates" className="m-0 list-none space-y-3 p-0">
            {updates.map((u) => (
              <li key={u.id} className="space-y-1 text-sm">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="mono font-medium">{u.image}</span>
                  <span className="mono">
                    {u.current} → {u.candidate}
                  </span>
                  <span className="text-muted-foreground">{typeWord(u)}</span>
                </span>
                {u.proposal ? (
                  <ProposalLink update={u} />
                ) : (
                  <Link to={updatePath(u.id)} className="underline underline-offset-2">
                    {u.canBump ? "Open bump PR" : "Review the update"}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="pt-3 text-sm">
          <Link to="/updates" className="underline underline-offset-2">
            All updates
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
