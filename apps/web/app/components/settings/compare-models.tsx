// Settings > Answer quality > Compare models (spec 176 D4): one golden set run once per chosen model
// for one role, one run at a time, side by side. The role setting is never written; the runs are
// ordinary runs that carry the comparison's id.
import type { EvalMatrixRole, EvalMatrixView, EvalSetSummary } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Input } from "@infra-plane/ui/components/ui/input";
import { Label } from "@infra-plane/ui/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { useCallback, useEffect, useState } from "react";
import { useCsrf } from "~/components/vm-actions";
import { cancelEvalMatrix, formatTime, listEvalMatrices, startEvalMatrix } from "~/lib/api";
import {
  isConfigured,
  type MatrixCandidate,
  matrixCandidates,
  matrixEntryState,
  matrixKey,
  matrixLabel,
  matrixMetrics,
  matrixProblem,
} from "~/lib/evals";
import { getModels, type ModelList, messageOfError } from "~/lib/models";

const POLL_MS = 2500;

const ROLE_TEXT: Record<EvalMatrixRole, string> = {
  answer: "Answer model",
  tools: "Tools model",
  judge: "Judge model",
};

/** The side-by-side view of one comparison: a column per model, a row per metric. */
export function MatrixTable({ matrix }: { matrix: EvalMatrixView }) {
  const metrics = matrixMetrics(matrix.role);
  return (
    <div data-slot="eval-matrix" data-state={matrix.state} className="space-y-2">
      <h4 className="text-sm font-semibold">
        {matrix.set}, {ROLE_TEXT[matrix.role].toLowerCase()}, started {formatTime(matrix.startedAt)}
      </h4>
      <Table aria-label={`Comparison of ${matrix.set}`}>
        <TableHeader>
          <TableRow>
            <TableHead>Metric</TableHead>
            {matrix.entries.map((e) => (
              <TableHead key={matrixKey(e)} data-slot="matrix-model">
                <span className="mono">{matrixLabel(e)}</span>
                {isConfigured(matrix, e) ? (
                  <span className="block font-normal text-fg-muted">configured now</span>
                ) : null}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow data-slot="matrix-state">
            <TableCell className="font-medium">State</TableCell>
            {matrix.entries.map((e) => (
              <TableCell key={matrixKey(e)}>{matrixEntryState(matrix, e.run)}</TableCell>
            ))}
          </TableRow>
          {metrics.map((m) => (
            <TableRow key={m.id} data-slot="matrix-metric" data-metric={m.id}>
              <TableCell className="font-medium">{m.label}</TableCell>
              {matrix.entries.map((e) => (
                <TableCell key={matrixKey(e)} className="tabular-nums">
                  {e.run && e.run.state === "finished" ? m.cell(e.run) : "-"}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function CompareModels({
  sets,
  onStarted,
}: {
  sets: readonly EvalSetSummary[];
  /** Called when a comparison starts or stops, so the page reads its runs again. */
  onStarted?: () => void;
}) {
  const csrf = useCsrf();
  const [models, setModels] = useState<ModelList | null>(null);
  const [matrices, setMatrices] = useState<EvalMatrixView[]>([]);
  const [set, setSet] = useState<string>(sets[0]?.name ?? "");
  const [role, setRole] = useState<EvalMatrixRole>("answer");
  const [chosen, setChosen] = useState<string[]>([]);
  const [typed, setTyped] = useState<{ provider: string; model: string }[]>([]);
  const [provider, setProvider] = useState("");
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getModels().then(setModels, () => setModels(null));
  }, []);

  const refresh = useCallback(async () => {
    try {
      setMatrices((await listEvalMatrices()).matrices);
    } catch {
      // The comparison is optional; a server without it shows an empty list.
      setMatrices([]);
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const going = matrices.some((m) => m.state === "running");
  useEffect(() => {
    if (!going) return;
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [going, refresh]);

  if (!models) return null;
  const candidates: MatrixCandidate[] = [
    ...matrixCandidates(models),
    ...typed
      .filter((t) => !matrixCandidates(models).some((c) => matrixKey(c) === matrixKey(t)))
      .map((t) => ({ ...t, usedBy: [] as string[] })),
  ];
  const picked = candidates.filter((c) => chosen.includes(matrixKey(c)));
  const problem = matrixProblem(set || null, picked);
  const providerName = provider || models.providers[0]?.name || "";

  function toggle(key: string) {
    setChosen((cur) => (cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key]));
  }

  function addTyped() {
    const name = model.trim();
    if (!providerName || !name) return;
    const entry = { provider: providerName, model: name };
    setTyped((cur) => (cur.some((t) => matrixKey(t) === matrixKey(entry)) ? cur : [...cur, entry]));
    setChosen((cur) => (cur.includes(matrixKey(entry)) ? cur : [...cur, matrixKey(entry)]));
    setModel("");
  }

  async function onStart() {
    setBusy(true);
    setError(null);
    try {
      await startEvalMatrix(
        { set, role, models: picked.map((p) => ({ provider: p.provider, model: p.model })) },
        csrf,
      );
      await refresh();
      onStarted?.();
    } catch (e) {
      setError(messageOfError(e));
    } finally {
      setBusy(false);
    }
  }

  async function onCancel(id: string) {
    setBusy(true);
    setError(null);
    try {
      await cancelEvalMatrix(id, csrf);
      await refresh();
      onStarted?.();
    } catch (e) {
      setError(messageOfError(e));
    } finally {
      setBusy(false);
    }
  }

  const running = matrices.find((m) => m.state === "running");
  return (
    <section data-slot="compare-models" aria-label="Compare models" className="space-y-3">
      <h3 className="text-base font-semibold">Compare models</h3>
      <p className="max-w-prose text-sm text-fg-muted">
        Run one set once for each model you choose, for one role, and read the results side by side.
        The runs go one after another, use the real models and cost model calls. Your settings stay
        as they are: the chosen model is used only for these runs.
      </p>
      {error ? (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1">
          <Label htmlFor="compare-set">Set to run</Label>
          <select
            id="compare-set"
            className="h-9 rounded-md border bg-transparent px-2 text-sm"
            value={set}
            onChange={(e) => setSet(e.target.value)}
          >
            {sets.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1">
          <Label htmlFor="compare-role">Role to compare</Label>
          <select
            id="compare-role"
            className="h-9 rounded-md border bg-transparent px-2 text-sm"
            value={role}
            onChange={(e) => setRole(e.target.value as EvalMatrixRole)}
          >
            {(Object.keys(ROLE_TEXT) as EvalMatrixRole[]).map((r) => (
              <option key={r} value={r}>
                {ROLE_TEXT[r]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <fieldset className="grid gap-1 border-0 p-0">
        <legend className="mb-1 text-sm font-medium">Models (two to eight)</legend>
        {candidates.length === 0 ? (
          <p className="text-sm text-fg-muted">
            No model is set for a role yet. Add one below, or set the roles under Models.
          </p>
        ) : null}
        {candidates.map((c) => (
          <label key={matrixKey(c)} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={chosen.includes(matrixKey(c))}
              onChange={() => toggle(matrixKey(c))}
            />
            <span className="mono">{matrixLabel(c)}</span>
            {c.usedBy.length > 0 ? (
              <span className="text-fg-muted">(set for {c.usedBy.join(", ")})</span>
            ) : null}
          </label>
        ))}
      </fieldset>
      {models.providers.length > 0 ? (
        <div className="flex flex-wrap items-end gap-3">
          <div className="grid gap-1">
            <Label htmlFor="compare-provider">Provider</Label>
            <select
              id="compare-provider"
              className="h-9 rounded-md border bg-transparent px-2 text-sm"
              value={providerName}
              onChange={(e) => setProvider(e.target.value)}
            >
              {models.providers.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-1">
            <Label htmlFor="compare-model">Another model</Label>
            <Input
              id="compare-model"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="model name"
            />
          </div>
          <Button type="button" variant="outline" size="sm" onClick={addTyped}>
            Add model
          </Button>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          size="sm"
          disabled={busy || problem !== null || running !== undefined}
          onClick={() => void onStart()}
        >
          Compare
        </Button>
        {running ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void onCancel(running.matrixId)}
          >
            Cancel comparison
          </Button>
        ) : null}
        <span className="text-sm text-fg-muted" data-slot="compare-hint">
          {running ? "A comparison is running." : (problem ?? "")}
        </span>
      </div>
      {matrices.map((m) => (
        <MatrixTable key={m.matrixId} matrix={m} />
      ))}
    </section>
  );
}
