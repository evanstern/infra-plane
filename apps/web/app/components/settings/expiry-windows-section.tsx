// Settings → Expiry windows (spec 065 D7): noticeDays and soonDays per kind. The file's value is
// the baseline shown beside each field; a blank field has no app override. One audited record
// holds the overrides, saved with the version the editor saw. Absent without an expiry source.
import { EXPIRY_KINDS, type ExpiryKind, type ExpiryWindowsView } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { Input } from "@infra-plane/ui/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { formatTime } from "@infra-plane/ui/lib/format";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { ApiError, getExpiryWindows, putExpiryWindows } from "~/lib/api";
import {
  FIELD_LABEL,
  formFromWindows,
  KIND_LABEL,
  type WindowField,
  type WindowsForm,
  windowsFromForm,
} from "~/lib/expiry";

const FIELDS: readonly WindowField[] = ["noticeDays", "soonDays"];

const SourceMark = ({ source }: { source: "default" | "file" | "app" }) => (
  <span className="ml-1 inline-block rounded border px-1 text-xs whitespace-nowrap text-muted-foreground">
    {source}
  </span>
);

function WindowsCard({
  view,
  csrf,
  onChanged,
}: {
  view: ExpiryWindowsView;
  csrf: string | null;
  onChanged: () => void;
}) {
  const [form, setForm] = useState<WindowsForm>(() => formFromWindows(view));
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);

  // A reload (after a save or a conflict) brings a new view: start the form from it.
  useEffect(() => setForm(formFromWindows(view)), [view]);

  const hasOverrides = view.version !== null;

  async function send(windows: Parameters<typeof putExpiryWindows>[0]) {
    setBusy(true);
    setSaved(false);
    try {
      await putExpiryWindows(windows, view.version, csrf);
      setProblems([]);
      setSaved(true);
      onChanged();
    } catch (e) {
      if (e instanceof ApiError && e.code === "expiry.conflict") {
        setProblems(["The windows changed since you opened them. They have been reloaded."]);
        onChanged();
      } else if (e instanceof ApiError && e.status === 403) {
        setProblems(["Only an operator can change the expiry windows."]);
      } else {
        setProblems([e instanceof ApiError && e.detail ? e.detail : "The windows were not saved."]);
      }
    } finally {
      setBusy(false);
    }
  }

  function save(ev: FormEvent) {
    ev.preventDefault();
    const parsed = windowsFromForm(form, view);
    if (!parsed.ok) {
      setSaved(false);
      setProblems(parsed.problems);
      return;
    }
    void send(parsed.windows);
  }

  const set = (kind: ExpiryKind, field: WindowField, value: string) =>
    setForm((f) => ({ ...f, [kind]: { ...f[kind], [field]: value } }));

  return (
    <Card data-testid="expiry-windows">
      <CardHeader>
        <CardTitle>
          <h2>Expiry windows</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Notice days: how long before an item expires it becomes expiring and appears in the Inbox.
          Soon days: how long before it moves to This week and a push goes out. The file's value is
          the baseline; a value here overrides it, and a blank field uses the file's.
        </p>
        <form aria-label="Expiry windows" onSubmit={save} className="space-y-4">
          <div className="relative overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Kind</TableHead>
                  {FIELDS.map((f) => (
                    <TableHead key={f}>{FIELD_LABEL[f]}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {EXPIRY_KINDS.map((k) => (
                  <TableRow key={k}>
                    <TableCell className="font-medium">{KIND_LABEL[k]}</TableCell>
                    {FIELDS.map((f) => (
                      <TableCell key={f} className="whitespace-normal">
                        <div className="flex flex-wrap items-center gap-2">
                          <Input
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={3650}
                            className="w-24"
                            aria-label={`${KIND_LABEL[k]} ${FIELD_LABEL[f].toLowerCase()}`}
                            placeholder={String(view.baseline[k][f])}
                            value={form[k][f]}
                            onChange={(e) => set(k, f, e.target.value)}
                          />
                          <span className="text-xs text-muted-foreground">
                            file value{" "}
                            <span className="tabular-nums" data-baseline={f}>
                              {view.baseline[k][f]}
                            </span>
                            , in force <span className="tabular-nums">{view.effective[k][f]}</span>
                            <span data-source={f} className="sr-only">
                              {view.sources[k][f]}
                            </span>
                            <SourceMark source={view.sources[k][f]} />
                          </span>
                        </div>
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {problems.length > 0 ? (
            <div role="alert" className="space-y-1 text-sm text-destructive">
              {problems.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </div>
          ) : null}
          {saved ? (
            <p role="status" className="text-sm">
              Saved. The next evaluation uses these windows.
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={busy}>
              Save windows
            </Button>
            {hasOverrides ? (
              <Button type="button" variant="outline" disabled={busy} onClick={() => void send({})}>
                Clear overrides
              </Button>
            ) : null}
            {view.updatedAt ? (
              <span className="text-xs text-muted-foreground">
                Last changed {formatTime(view.updatedAt)}
                {view.updatedBy ? ` by ${view.updatedBy}` : ""}
              </span>
            ) : null}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

/** Loads the windows and shows them; nothing at all without an expiry source. */
export function ExpiryWindowsSection({ csrf }: { csrf: string | null }) {
  const [view, setView] = useState<ExpiryWindowsView | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    getExpiryWindows().then(
      (v) => {
        setView(v);
        setFailed(false);
      },
      () => setFailed(true),
    );
  }, []);
  useEffect(load, [load]);
  if (view === null) {
    return failed ? (
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Expiry windows</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">The expiry windows could not be loaded.</p>
        </CardContent>
      </Card>
    ) : null;
  }
  if (!view.configured) return null;
  return <WindowsCard view={view} csrf={csrf} onChanged={load} />;
}
