// The evidence body of iac.drifted (spec 073): the workspace's resources that differ from what its
// tool recorded, from the latest scheduled check that succeeded. The item names the workspace
// (`iac.drifted:<workspace>`). Addresses, actions and attribute names only; never a value.
import type { IacWorkspaceFinding } from "@infra-plane/contracts";
import { useEffect, useState } from "react";
import { getDriftCheck, getDriftChecks, type InboxItem } from "~/lib/api";
import { resourceLine } from "~/lib/drift-checks";

type Loaded = { workspace: IacWorkspaceFinding | null } | null;

async function latestWorkspace(id: string): Promise<IacWorkspaceFinding | null> {
  const list = await getDriftChecks(5);
  const latest = list.checks.find((c) => c.outcome === "succeeded");
  if (!latest) return null;
  const check = await getDriftCheck(latest.id);
  return check?.workspaces.find((w) => w.id === id) ?? null;
}

export function IacDriftedBody({ item }: { item: InboxItem }) {
  const id = item.id.slice(item.kind.length + 1);
  const [loaded, setLoaded] = useState<Loaded>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    latestWorkspace(id).then(
      (workspace) => {
        if (!cancelled) setLoaded({ workspace });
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
    return (
      <p className="text-sm text-muted-foreground">The workspace's findings could not be read.</p>
    );
  }
  if (loaded === null) return <p className="text-sm text-muted-foreground">Loading...</p>;
  const ws = loaded.workspace;
  if (ws === null || ws.state !== "drifted") {
    return (
      <p className="text-sm text-muted-foreground">
        The latest check no longer finds drift in this workspace.
      </p>
    );
  }
  return (
    <section aria-label="Resources that differ" className="space-y-1">
      <h3 className="text-sm font-semibold">Resources that differ</h3>
      {ws.resources.length === 0 ? (
        <p className="text-sm text-muted-foreground">The plan found drift but gave no details.</p>
      ) : (
        <ul aria-label={`Resources of ${ws.id}`} className="mono space-y-1 text-xs">
          {ws.resources.map((r) => (
            <li key={`${r.addr}:${r.action}`}>{resourceLine(r)}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
