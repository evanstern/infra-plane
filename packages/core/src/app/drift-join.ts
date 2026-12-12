// The drift join (spec 056 FR-004, research R3 and R4): per stack, the declared sources, the
// on-host sources and the running workloads become findings and one state per column. Pure: it
// reads nothing and stores nothing; the drift service feeds it.
import type {
  DriftFinding,
  DriftReport,
  DriftSourceStatus,
  DriftState,
  DriftUnitRow,
  StackDrift,
} from "@infra-plane/contracts";
import type {
  DeclaredStack,
  DesiredStateDescription,
  DesiredStateIssue,
} from "../ports/desired-state.js";
import { UNGROUPED_STACK, type Workload } from "../ports/workload-runtime.js";
import { hasVariable, normalizeImageRef, sameImage, showRunning } from "./drift-image.js";

/** What one source answered at one read. */
export interface SourceRead {
  readonly desc: DesiredStateDescription;
  readonly stacks: readonly DeclaredStack[];
  readonly issues: readonly DesiredStateIssue[];
  /** Redacted reason the whole source could not be read; null when it answered. */
  readonly failed: string | null;
  readonly readAt: Date;
}

export interface RunningHost {
  readonly reachable: boolean;
  /** Stack name to its workloads, for the stacks the host reported. */
  readonly stacks: ReadonlyMap<string, readonly Workload[]>;
}

/** Host name to what runs there. Null: no runtime is configured. */
export type RunningView = ReadonlyMap<string, RunningHost>;

const SEVERITY: Record<DriftState, number> = { "in-sync": 0, unknown: 1, missing: 2, drifted: 3 };

const keyOf = (host: string, stack: string): string => `${host}\u0000${stack}`;

interface Declaration {
  readonly desc: DesiredStateDescription;
  readonly stack: DeclaredStack;
}

const summaryOf = (d: DeclaredStack): string =>
  d.units
    .map((u) => `${u.name}=${u.image ?? "(no image)"}`)
    .sort()
    .join(", ")
    .slice(0, 300);

const finding = (
  kind: DriftFinding["kind"],
  unit: string | null,
  declared: string | null,
  actual: string | null,
  sourceId: string | null,
): DriftFinding => ({ kind, unit, declared, actual, sourceId });

const imageOf = (w: Workload): { ref: string; digest: string | null } | null =>
  w.image ? { ref: w.image.ref, digest: w.image.digest } : null;

export const joinDrift = (
  reads: readonly SourceRead[],
  running: RunningView | null,
  readAt: Date,
): DriftReport => {
  const declaredReads = reads.filter((r) => r.desc.role === "declared");
  const onHostReads = reads.filter((r) => r.desc.role === "on-host");

  const declMap = new Map<string, Declaration[]>();
  const onHostMap = new Map<string, Declaration[]>();
  const add = (
    map: Map<string, Declaration[]>,
    desc: DesiredStateDescription,
    s: DeclaredStack,
  ) => {
    const k = keyOf(s.host, s.stack);
    map.set(k, [...(map.get(k) ?? []), { desc, stack: s }]);
  };
  for (const r of declaredReads) for (const s of r.stacks) add(declMap, r.desc, s);
  for (const r of onHostReads) for (const s of r.stacks) add(onHostMap, r.desc, s);

  /** Stacks a source named in an issue: the file is unreadable, so what it declares is unknown. */
  const declIssues = new Set<string>();
  const onHostIssues = new Set<string>();
  const issueStacks = new Map<string, { host: string; stack: string }>();
  for (const r of reads) {
    for (const i of r.issues) {
      if (i.host === null || i.stack === null) continue;
      const k = keyOf(i.host, i.stack);
      (r.desc.role === "declared" ? declIssues : onHostIssues).add(k);
      issueStacks.set(k, { host: i.host, stack: i.stack });
    }
  }
  const declaredFailed = declaredReads.some((r) => r.failed !== null);
  const onHostFailed = onHostReads.some((r) => r.failed !== null);
  const declaredSourcesOk = declaredReads.length > 0;
  const onHostConfigured = onHostReads.length > 0;

  // The stacks that run, keyed like the declarations.
  const runMap = new Map<string, { host: string; stack: string; workloads: readonly Workload[] }>();
  if (running) {
    for (const [host, h] of running) {
      if (!h.reachable) continue;
      for (const [stack, workloads] of h.stacks) {
        // Workloads outside any group are not a stack unless a source declares one by that name.
        if (stack === UNGROUPED_STACK && !declMap.has(keyOf(host, stack))) continue;
        if (workloads.length > 0) runMap.set(keyOf(host, stack), { host, stack, workloads });
      }
    }
  }

  const keys = new Map<string, { host: string; stack: string }>();
  for (const map of [declMap, onHostMap]) {
    for (const [k, v] of map) {
      const s = v[0]?.stack;
      if (s) keys.set(k, { host: s.host, stack: s.stack });
    }
  }
  for (const [k, v] of issueStacks) keys.set(k, v);
  for (const [k, v] of runMap) keys.set(k, { host: v.host, stack: v.stack });

  const rows: StackDrift[] = [];
  for (const [key, { host, stack }] of keys) {
    const decls = declMap.get(key) ?? [];
    const unitDecls = decls.filter((d) => d.desc.units);
    const primary = unitDecls[0];
    const onHosts = onHostMap.get(key) ?? [];
    const onHostPrimary = onHosts.find((d) => d.desc.units);
    const findings: DriftFinding[] = [];

    // --- Declared column ---
    let declaredState: DriftState;
    if (decls.length > 0) {
      declaredState = "in-sync";
      if (primary) {
        const first = summaryOf(primary.stack);
        for (const other of unitDecls.slice(1)) {
          if (summaryOf(other.stack) !== first) {
            declaredState = "drifted";
            findings.push(
              finding(
                "conflicting-declarations",
                null,
                `${primary.desc.id}: ${first}`,
                `${other.desc.id}: ${summaryOf(other.stack)}`,
                other.desc.id,
              ),
            );
          }
        }
      }
    } else if (declIssues.has(key) || declaredFailed || !declaredSourcesOk) {
      declaredState = "unknown";
    } else {
      declaredState = "missing";
    }

    // --- Running column ---
    let runningState: DriftState | null = null;
    const unitRunning = new Map<string, string[]>();
    const host_ = running?.get(host);
    if (running) {
      if (!host_ || !host_.reachable) {
        runningState = "unknown";
      } else {
        const run = runMap.get(key);
        const ws = run?.workloads ?? [];
        const up = ws.some((w) => w.state === "running");
        if (decls.length === 0) {
          if (ws.length === 0) {
            runningState = "missing";
          } else if (declaredState === "unknown") {
            runningState = "unknown";
          } else {
            // Running here, declared nowhere: perhaps declared for another host.
            const elsewhere = [...declMap.values()]
              .flat()
              .find(
                (d) =>
                  d.stack.stack === stack &&
                  d.stack.host !== host &&
                  !runMap.has(keyOf(d.stack.host, stack)),
              );
            if (elsewhere) {
              findings.push(
                finding("host-differs", null, elsewhere.stack.host, host, elsewhere.desc.id),
              );
            } else {
              findings.push(finding("undeclared", null, null, stack, null));
            }
            runningState = "drifted";
          }
        } else if (!up) {
          // Declared, and nothing of it runs here: perhaps it runs on another host instead.
          const there = [...runMap.values()].find(
            (r) => r.stack === stack && r.host !== host && !declMap.has(keyOf(r.host, stack)),
          );
          if (there) {
            findings.push(
              finding("host-differs", null, host, there.host, decls[0]?.desc.id ?? null),
            );
          } else {
            findings.push(finding("not-running", null, stack, null, null));
          }
          runningState = "missing";
        } else if (!primary) {
          runningState = "in-sync";
        } else {
          let drifted = false;
          let unresolved = false;
          const named = ws.filter((w) => w.unit !== undefined && w.unit !== null);
          if (named.length === 0) {
            // The runtime cannot say which unit a workload is: nothing can be matched.
            runningState = "unknown";
          } else {
            for (const w of named) {
              const u = w.unit as string;
              unitRunning.set(u, [...(unitRunning.get(u) ?? []), w.image?.ref ?? "(no image)"]);
            }
            for (const u of primary.stack.units) {
              const matches = named.filter((w) => w.unit === u.name);
              if (matches.length === 0) {
                findings.push(finding("unit-missing", u.name, u.image, null, primary.desc.id));
                drifted = true;
                continue;
              }
              if (u.image === null) continue;
              if (hasVariable(u.image)) {
                const refs = [...new Set(matches.map((w) => w.image?.ref ?? "(no image)"))];
                findings.push(
                  finding("unresolved-variable", u.name, u.image, refs.join(", "), primary.desc.id),
                );
                unresolved = true;
                continue;
              }
              const seen = new Set<string>();
              for (const w of matches) {
                const img = imageOf(w);
                const shown = img ? showRunning(u.image, img) : "(no image)";
                if (seen.has(shown)) continue;
                seen.add(shown);
                if (!img || !sameImage(u.image, img)) {
                  findings.push(finding("image-differs", u.name, u.image, shown, primary.desc.id));
                  drifted = true;
                }
              }
            }
            const declaredNames = new Set(primary.stack.units.map((u) => u.name));
            for (const [name, refs] of unitRunning) {
              if (declaredNames.has(name)) continue;
              findings.push(
                finding("unit-extra", name, null, [...new Set(refs)].join(", "), primary.desc.id),
              );
              drifted = true;
            }
            runningState = drifted ? "drifted" : unresolved ? "unknown" : "in-sync";
          }
        }
      }
    }

    // --- On host column ---
    let onHostState: DriftState | null = null;
    if (onHostConfigured) {
      if (onHosts.length > 0) {
        onHostState = "in-sync";
        if (onHostPrimary) {
          const disk = onHostPrimary.stack;
          const want = primary?.stack;
          if (!want) {
            onHostState = "drifted";
            findings.push(finding("on-host-differs", null, null, stack, onHostPrimary.desc.id));
          } else {
            const names = new Set([
              ...want.units.map((u) => u.name),
              ...disk.units.map((u) => u.name),
            ]);
            for (const name of [...names].sort()) {
              const d = want.units.find((u) => u.name === name);
              const o = disk.units.find((u) => u.name === name);
              const same =
                d && o
                  ? d.image === o.image ||
                    (d.image !== null &&
                      o.image !== null &&
                      !hasVariable(d.image) &&
                      !hasVariable(o.image) &&
                      normalizeImageRef(d.image) === normalizeImageRef(o.image))
                  : false;
              if (same) continue;
              onHostState = "drifted";
              findings.push(
                finding(
                  "on-host-differs",
                  name,
                  d ? (d.image ?? "(no image)") : null,
                  o ? (o.image ?? "(no image)") : null,
                  onHostPrimary.desc.id,
                ),
              );
            }
          }
        }
      } else if (onHostIssues.has(key) || onHostFailed) {
        onHostState = "unknown";
      } else {
        onHostState = "missing";
        if (decls.length > 0) {
          const src = onHostReads[0]?.desc.id ?? null;
          findings.push(finding("on-host-differs", null, stack, null, src));
        }
      }
    }

    // --- The stack's units, image per column ---
    const unitNames = new Set<string>([
      ...(primary?.stack.units.map((u) => u.name) ?? []),
      ...(onHostPrimary?.stack.units.map((u) => u.name) ?? []),
      ...unitRunning.keys(),
    ]);
    const units: DriftUnitRow[] = [...unitNames].sort().map((name) => ({
      unit: name,
      declared: primary?.stack.units.find((u) => u.name === name)?.image ?? null,
      onHost: onHostPrimary?.stack.units.find((u) => u.name === name)?.image ?? null,
      running: unitRunning.has(name) ? [...new Set(unitRunning.get(name))].join(", ") : null,
    }));

    rows.push({
      host,
      stack,
      declared: declaredState,
      onHost: onHostState,
      running: runningState,
      findings,
      units,
    });
  }

  const worst = (s: StackDrift): number =>
    Math.max(
      SEVERITY[s.declared],
      s.onHost ? SEVERITY[s.onHost] : 0,
      s.running ? SEVERITY[s.running] : 0,
    );
  rows.sort(
    (a, b) => worst(b) - worst(a) || a.host.localeCompare(b.host) || a.stack.localeCompare(b.stack),
  );

  const sources: DriftSourceStatus[] = reads.map((r) => {
    const issueText = r.issues
      .map((i) => (i.file ? `${i.file}: ${i.message}` : i.message))
      .join("; ")
      .slice(0, 500);
    const error = r.failed ?? (issueText === "" ? null : issueText);
    return {
      id: r.desc.id,
      adapter: r.desc.adapter,
      role: r.desc.role,
      ok: error === null,
      error,
      readAt: r.readAt.toISOString(),
    };
  });

  return { stacks: rows, sources, readAt: readAt.toISOString() };
};

/** Whether a stack needs a look: any column drifted or missing (unknown alone is not drift). */
export const isDrifted = (s: StackDrift): boolean =>
  [s.declared, s.onHost, s.running].some((st) => st === "drifted" || st === "missing");
