// Settings → Wikis (spec 121 D2): the wikis the assistant reads besides the bundled app docs. One
// row per wiki: name, label, origin (bundled, the wikis file, or the app), notes, version and
// problems. A wiki whose folder is unreadable or malformed is listed with its problems and never
// blocks the others. Actions edit the app's record; the folder itself is never touched.
import type { WikiList, WikiView } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Dialog, DialogContent } from "@infra-plane/ui/components/ui/dialog";
import { useCallback, useEffect, useState } from "react";
import { getWikis, putWiki, removeWiki } from "~/lib/api";
import { COULD_NOT_BE_READ, wikisState } from "~/lib/settings-states";
import { problemSummary, versionText, wikiOverrideNames } from "~/lib/wikis";
import { DetailList, RowDialog, SettingsRow, SettingsRows } from "./settings-row";
import { useReportSettingsSection } from "./settings-shell";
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

/** The row's state in words (spec 164 D3). */
export function wikiRowState(w: WikiView): string {
  switch (w.status) {
    case "ok":
      return "No problems.";
    case "problems":
      return `${problemSummary(w) ?? "Problems"}.`;
    case "unreadable":
      return "Cannot be read.";
    default:
      return "Disabled.";
  }
}

/** What the row dropped: name, origin, notes, version, status and the problems list. */
function WikiFacts({ wiki: w }: { wiki: WikiView }) {
  return (
    <DetailList
      items={[
        [
          "Name",
          <span key="n" className="mono">
            {w.name}
          </span>,
        ],
        [
          "Origin",
          <span key="o">
            {ORIGIN_TEXT[w.origin]}
            {w.recordVersion !== null && w.origin === "file" ? (
              <span className="ml-1 inline-block rounded border px-1 text-xs text-muted-foreground">
                app override
              </span>
            ) : null}
          </span>,
        ],
        ["Notes", w.notes],
        [
          "Version",
          <span key="v" className="mono">
            {versionText(w)}
          </span>,
        ],
        [
          "Status",
          <span key="s">
            <WikiStatus wiki={w} />
            {w.problems.length > 0 ? (
              <ul className="mt-1 list-disc pl-4 text-xs">
                {w.problems.map((p) => (
                  <li key={`${p.note ?? ""}:${p.message}`}>{p.message}</li>
                ))}
              </ul>
            ) : null}
          </span>,
        ],
      ]}
    />
  );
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
  const [details, setDetails] = useState<WikiView | null>(null);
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
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        The assistant answers from these wikis besides the bundled app docs, and cites a note with
        its wiki's label and version. A wiki is a folder of notes mounted into the container.
      </p>
      {failure ? (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      ) : null}
      <SettingsRows label="Wikis">
        {list.wikis.map((w) => (
          <SettingsRow
            key={w.name}
            ariaLabel={w.name}
            name={w.label}
            state={wikiRowState(w)}
            mark={w.status === "problems" || w.status === "unreadable" ? "fail" : null}
            markText={w.status === "problems" ? "Problems" : "Cannot be read"}
            actions={
              w.origin === "bundled" ? (
                <Button type="button" variant="outline" size="sm" onClick={() => setDetails(w)}>
                  Details
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy !== null}
                  onClick={() => setEditing({ wiki: w })}
                >
                  Edit
                </Button>
              )
            }
          />
        ))}
      </SettingsRows>
      {list.wikis.every((w) => w.origin === "bundled") ? (
        <p className="text-sm text-muted-foreground">No other wiki is set up yet.</p>
      ) : null}

      {editing === null ? (
        <Button type="button" onClick={() => setEditing({ wiki: null })}>
          Add wiki
        </Button>
      ) : editing.wiki === null ? (
        <WikiForm
          key="new"
          initial={null}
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
      ) : null}

      <RowDialog
        open={editing?.wiki != null}
        onClose={() => setEditing(null)}
        title={editing?.wiki ? `Edit ${editing.wiki.name}` : "Edit wiki"}
      >
        {editing?.wiki ? (
          <>
            <WikiFacts wiki={editing.wiki} />
            <WikiForm
              key={editing.wiki.name}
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
            <div className="flex flex-wrap gap-2 border-t pt-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy !== null}
                onClick={() => {
                  const w = editing.wiki as WikiView;
                  setEditing(null);
                  void run(w.name, () =>
                    putWiki(w.name, { ...w.overrides, enabled: !w.enabled }, w.recordVersion, csrf),
                  );
                }}
              >
                {editing.wiki.enabled ? "Disable" : "Enable"}
              </Button>
              {editing.wiki.recordVersion !== null ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy !== null}
                  onClick={() => {
                    const w = editing.wiki as WikiView;
                    setEditing(null);
                    setRemoving(w);
                  }}
                >
                  {editing.wiki.origin === "app" ? "Remove" : "Reset"}
                </Button>
              ) : null}
            </div>
          </>
        ) : null}
      </RowDialog>
      <RowDialog
        open={details !== null}
        onClose={() => setDetails(null)}
        title={details ? `Details of ${details.name}` : "Details"}
      >
        {details ? <WikiFacts wiki={details} /> : null}
      </RowDialog>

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
    </div>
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
  useReportSettingsSection(list ? wikisState(list) : failed ? COULD_NOT_BE_READ : null);
  if (list === null) {
    return failed ? (
      <div>
        <p className="text-sm text-muted-foreground">Wikis could not be loaded.</p>
      </div>
    ) : null;
  }
  return <WikisCard list={list} csrf={csrf} onChanged={load} />;
}
