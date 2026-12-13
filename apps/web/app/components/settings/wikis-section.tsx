// Settings → Wikis (spec 121 D2): the wikis the assistant reads besides the bundled app docs. One
// row per wiki: name, label, origin (bundled, the wikis file, or the app), notes, version and
// problems. A wiki whose folder is unreadable or malformed is listed with its problems and never
// blocks the others. Actions edit the app's record; the folder itself is never touched.
import type { WikiList, WikiView } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { Dialog, DialogContent } from "@infra-plane/ui/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { useCallback, useEffect, useState } from "react";
import { getWikis, putWiki, removeWiki } from "~/lib/api";
import { problemSummary, versionText, wikiOverrideNames } from "~/lib/wikis";
import { WikiForm } from "./wikis-form";

const ORIGIN_TEXT = { bundled: "bundled", file: "wikis file", app: "app" } as const;

function WikiStatus({ wiki }: { wiki: WikiView }) {
  switch (wiki.status) {
    case "ok":
      return <StatusBadge family="Check" state="up" aria-label="ok" />;
    case "problems":
      return (
        <StatusBadge
          family="Marker"
          state="destructive"
          detail={problemSummary(wiki) ?? "problems"}
        />
      );
    case "unreadable":
      return <StatusBadge family="Check" state="down" detail="cannot be read" />;
    default:
      return <StatusBadge family="Coverage" state="not-applicable" detail="disabled" />;
  }
}

type Editing = { wiki: WikiView | null } | null;

export function WikisCard({
  list,
  csrf,
  onChanged,
}: {
  list: WikiList;
  csrf: string | null;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState<Editing>(null);
  const [removing, setRemoving] = useState<WikiView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  async function run(name: string, action: () => Promise<unknown>) {
    setBusy(name);
    setFailure(null);
    try {
      await action();
      onChanged();
    } catch (e) {
      setFailure(`${name}: ${e instanceof Error ? e.message : "error"}`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card data-testid="wikis">
      <CardHeader>
        <CardTitle>
          <h2>Wikis</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          The assistant answers from these wikis besides the bundled app docs, and cites a note with
          its wiki's label and version. A wiki is a folder of notes mounted into the container.
        </p>
        {failure ? (
          <p role="alert" className="text-sm text-destructive">
            {failure}
          </p>
        ) : null}
        <div className="relative overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Label</TableHead>
                <TableHead>Origin</TableHead>
                <TableHead>Notes</TableHead>
                <TableHead>Version</TableHead>
                <TableHead>Problems</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.wikis.map((w) => (
                <TableRow key={w.name}>
                  <TableCell className="mono font-medium">{w.name}</TableCell>
                  <TableCell>{w.label}</TableCell>
                  <TableCell>
                    {ORIGIN_TEXT[w.origin]}
                    {w.recordVersion !== null && w.origin === "file" ? (
                      <span className="ml-1 inline-block rounded border px-1 text-xs text-muted-foreground">
                        app override
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell>{w.notes}</TableCell>
                  <TableCell className="mono whitespace-normal">{versionText(w)}</TableCell>
                  <TableCell className="whitespace-normal">
                    <WikiStatus wiki={w} />
                    {w.problems.length > 0 ? (
                      <ul className="mt-1 list-disc pl-4 text-xs">
                        {w.problems.map((p) => (
                          <li key={`${p.note ?? ""}:${p.message}`}>{p.message}</li>
                        ))}
                      </ul>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    {w.origin === "bundled" ? null : (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy !== null}
                          onClick={() => setEditing({ wiki: w })}
                        >
                          Edit
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy !== null}
                          onClick={() =>
                            void run(w.name, () =>
                              putWiki(
                                w.name,
                                { ...w.overrides, enabled: !w.enabled },
                                w.recordVersion,
                                csrf,
                              ),
                            )
                          }
                        >
                          {w.enabled ? "Disable" : "Enable"}
                        </Button>
                        {w.recordVersion !== null ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busy !== null}
                            onClick={() => setRemoving(w)}
                          >
                            {w.origin === "app" ? "Remove" : "Reset"}
                          </Button>
                        ) : null}
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        {list.wikis.every((w) => w.origin === "bundled") ? (
          <p className="text-sm text-muted-foreground">No other wiki is set up yet.</p>
        ) : null}

        {editing === null ? (
          <Button type="button" onClick={() => setEditing({ wiki: null })}>
            Add wiki
          </Button>
        ) : (
          <WikiForm
            key={editing.wiki?.name ?? "new"}
            initial={editing.wiki}
            csrf={csrf}
            onSaved={() => {
              setEditing(null);
              onChanged();
            }}
            onCancel={() => setEditing(null)}
            onReload={() => {
              setEditing(null);
              onChanged();
            }}
          />
        )}

        <Dialog open={removing !== null} onOpenChange={(o) => (o ? undefined : setRemoving(null))}>
          <DialogContent
            title="Remove wiki settings"
            description="Drop the app's settings for this wiki"
            className="top-[20vh] max-w-md"
          >
            {removing ? (
              <div className="grid gap-4 p-4">
                <h2 className="text-lg font-semibold">
                  {removing.origin === "app" ? "Remove" : "Reset"} {removing.name}?
                </h2>
                <p className="text-sm">
                  {removing.origin === "app"
                    ? `${removing.name} exists only in the app, so the assistant stops reading it. The folder is not touched.`
                    : `${removing.name} goes back to its entry in the wikis file. The app drops ${
                        wikiOverrideNames(removing.overrides).join(", ") || "its settings"
                      }.`}
                </p>
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" onClick={() => setRemoving(null)}>
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={() => {
                      const w = removing;
                      setRemoving(null);
                      void run(w.name, () => removeWiki(w.name, w.recordVersion, csrf));
                    }}
                  >
                    {removing.origin === "app" ? "Remove wiki" : "Reset to file values"}
                  </Button>
                </div>
              </div>
            ) : null}
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}

/** Loads the list and shows it; a failed load is said, not hidden. */
export function WikisSection({ csrf }: { csrf: string | null }) {
  const [list, setList] = useState<WikiList | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    getWikis().then(
      (l) => {
        setList(l);
        setFailed(false);
      },
      () => setFailed(true),
    );
  }, []);
  useEffect(load, [load]);
  if (list === null) {
    return failed ? (
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Wikis</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">Wikis could not be loaded.</p>
        </CardContent>
      </Card>
    ) : null;
  }
  return <WikisCard list={list} csrf={csrf} onChanged={load} />;
}
