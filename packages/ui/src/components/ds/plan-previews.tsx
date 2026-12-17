import {
  type DeployPreview,
  type DeployPreviewKind,
  describeIacCounts,
  parseIacPlanTable,
  parseRecordTable,
  summarizeIacChanges,
} from "@infra-plane/contracts";
import { cn } from "../../lib/utils";
import { type DiffHunk, type DiffLine, DiffView } from "./diff-view";
import { StatusBadge } from "./status-badge";

/** The heading each preview shows under (spec 058). */
export const PREVIEW_TITLE: Record<DeployPreviewKind, string> = {
  "compose-diff": "Compose diff",
  "check-diff": "Check-mode diff",
  "dry-run": "Dry run",
  "route-diff": "Route diff",
  "record-table": "DNS records",
  "iac-plan": "IaC plan",
  "ext-call": "Tool call",
  "host-command": "Host command",
  "cert-renewal": "Certificate renewal",
  "network-scan": "Network scan",
  "sandbox-check": "Sandbox check",
};

/** One line on where each preview comes from, so the operator knows what it can and cannot prove. */
export const PREVIEW_NOTE: Record<DeployPreviewKind, string> = {
  "compose-diff": "The declared files at the target revision against the last deployed revision.",
  "check-diff": "What the runner's check mode reports it would change. Nothing was changed.",
  "dry-run": "What the runner's dry run reports. Nothing was changed.",
  "route-diff": "The route files the repository declares against the files the proxy serves now.",
  "record-table":
    "The DNS records the repository declares against the records the server holds now.",
  "iac-plan":
    "The saved plan the IaC tool made for the workspace. Applying runs exactly this plan; nothing has been changed yet.",
  "ext-call":
    "The server, the tool and the arguments the gateway will send. Nothing has been sent. infra-plane cannot undo what that server then does.",
  "host-command":
    "The host, the runbook account, the timeout and the exact text the host's shell will run. Nothing has run. infra-plane cannot undo what the command then does.",
  "cert-renewal":
    "The certificate, the host, the runbook account and the exact renew and reload commands. Nothing has run. The renewal counts as done only when the expiry watch then sees a later expiry.",
  "network-scan":
    "The subnet, the probes and the traffic they send. Nothing has been sent. Probing a network you do not own, or one whose owner has not agreed, can be a breach of policy or of law.",
  "sandbox-check":
    "The files were checked in a throwaway sandbox with no network and no credentials. A failed check is a warning: the plan can still be approved.",
};

export interface ParsedDiff {
  /** Lines before the first file, shown as plain text. */
  notes: string[];
  files: { file: string; hunks: DiffHunk[] }[];
}

const pathOf = (header: string): string => {
  const p = header.replace(/^(---|\+\+\+) /, "").trim();
  return p.startsWith("a/") || p.startsWith("b/") ? p.slice(2) : p;
};

/**
 * Reads unified diff text (the core's compose diff, or a runner's check-mode output) into files
 * and hunks for the diff view. Text with no `---`/`+++` file header gives no files, and the caller
 * shows it as plain text.
 */
export function parseUnifiedDiff(text: string): ParsedDiff {
  const out: ParsedDiff = { notes: [], files: [] };
  const rows = text.split("\n");
  let current: { file: string; hunks: DiffHunk[] } | null = null;
  let hunk: { header: string; lines: DiffLine[] } | null = null;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i] ?? "";
    if (row.startsWith("--- ") && (rows[i + 1] ?? "").startsWith("+++ ")) {
      const after = pathOf(rows[i + 1] ?? "");
      current = { file: after === "/dev/null" ? pathOf(row) : after, hunks: [] };
      out.files.push(current);
      hunk = null;
      i++;
      continue;
    }
    if (!current) {
      if (row !== "") out.notes.push(row);
      continue;
    }
    if (row.startsWith("@@")) {
      hunk = { header: row, lines: [] };
      current.hunks.push(hunk);
      continue;
    }
    if (row === "" && i === rows.length - 1) continue;
    if (!hunk) {
      hunk = { header: "", lines: [] };
      current.hunks.push(hunk);
    }
    const sign = row[0];
    hunk.lines.push({
      kind: sign === "+" ? "added" : sign === "-" ? "removed" : "context",
      text: sign === "+" || sign === "-" || sign === " " ? row.slice(1) : row,
    });
  }
  return out;
}

const OP_WORD = { add: "Add", change: "Change", remove: "Remove" } as const;

/** The rows of a `record-table` preview: what is added, changed and removed, before and after. */
function RecordTable({ text }: { text: string }) {
  const rows = parseRecordTable(text);
  if (rows.length === 0) {
    return (
      <pre
        data-slot="preview-text"
        className="m-0 rounded-md bg-bg-sunken p-2 font-mono text-sm break-all whitespace-pre-wrap"
      >
        {text === "" ? "The preview is empty." : text}
      </pre>
    );
  }
  return (
    <div className="relative overflow-x-auto rounded-md border border-border">
      <table data-slot="record-table" className="w-full border-collapse text-left text-sm">
        <thead className="bg-bg-sunken text-fg-muted">
          <tr>
            <th scope="col" className="px-2 py-1 font-medium">
              Change
            </th>
            <th scope="col" className="px-2 py-1 font-medium">
              Name
            </th>
            <th scope="col" className="px-2 py-1 font-medium">
              Type
            </th>
            <th scope="col" className="px-2 py-1 font-medium">
              Before
            </th>
            <th scope="col" className="px-2 py-1 font-medium">
              After
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.name}\u0000${r.type}`} data-op={r.op} className="border-t border-border">
              <td className="px-2 py-1">{OP_WORD[r.op]}</td>
              <td className="mono px-2 py-1 break-all">{r.name}</td>
              <td className="mono px-2 py-1">{r.type}</td>
              <td className="mono px-2 py-1 break-all">{r.before === "" ? "-" : r.before}</td>
              <td className="mono px-2 py-1 break-all">{r.after === "" ? "-" : r.after}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The rows of an `iac-plan` preview: the action and the resource address. */
function IacTable({ text }: { text: string }) {
  const rows = parseIacPlanTable(text);
  if (rows.length === 0) {
    return (
      <pre
        data-slot="preview-text"
        className="m-0 rounded-md bg-bg-sunken p-2 font-mono text-sm break-all whitespace-pre-wrap"
      >
        {text === "" ? "The preview is empty." : text}
      </pre>
    );
  }
  const summary = summarizeIacChanges(rows);
  return (
    <div className="flex flex-col gap-2">
      <p data-slot="iac-plan-counts" className="m-0 text-sm">
        {describeIacCounts(summary.counts)}
      </p>
      {summary.risky ? (
        <p
          data-slot="iac-plan-risky"
          role="status"
          className="m-0 flex flex-wrap items-center gap-2 text-sm"
        >
          <StatusBadge family="Marker" state="destructive" />
          This plan destroys or replaces resources; applying needs a typed reason.
        </p>
      ) : null}
      <div className="relative overflow-x-auto rounded-md border border-border">
        <table data-slot="iac-plan-table" className="w-full border-collapse text-left text-sm">
          <thead className="bg-bg-sunken text-fg-muted">
            <tr>
              <th scope="col" className="px-2 py-1 font-medium">
                Action
              </th>
              <th scope="col" className="px-2 py-1 font-medium">
                Resource
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const risky = r.action === "delete" || r.action === "replace";
              return (
                <tr
                  key={`${r.action}\u0000${r.addr}`}
                  data-op={r.action}
                  data-risky={risky ? "true" : undefined}
                  className="border-t border-border"
                >
                  <td className="space-x-1 px-2 py-1">
                    <span>{r.action}</span>
                    {risky ? <StatusBadge family="Marker" state="destructive" /> : null}
                  </td>
                  <td className="mono px-2 py-1 break-all">{r.addr}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * The result of one sandbox check (spec 181 D8): "Checked in a sandbox: passed" or "failed", with
 * the guard-screened excerpt behind a disclosure. A failed check is a warning, never a block.
 */
export function SandboxCheckResult({
  preview,
  className,
}: {
  preview: DeployPreview;
  className?: string;
}) {
  const ev = preview.sandbox;
  if (!preview.ok || !ev) {
    return (
      <p
        role="status"
        data-slot="sandbox-check"
        data-state="unavailable"
        className={cn("m-0 text-sm", className)}
      >
        <span className="font-semibold">Not checked in a sandbox.</span>{" "}
        {preview.error ?? "The check did not run."} The plan can still be approved.
      </p>
    );
  }
  return (
    <div
      data-slot="sandbox-check"
      data-state={ev.passed ? "passed" : "failed"}
      className={cn("flex flex-col gap-1 text-sm", className)}
    >
      <p role="status" className="m-0">
        <span className="font-semibold">
          Checked in a sandbox: {ev.passed ? "passed" : "failed"}
        </span>{" "}
        <span className="text-fg-muted">
          ({ev.recipe}, {ev.sandboxKind}
          {ev.exitCode === null ? ", timed out" : ev.passed ? "" : `, exit ${ev.exitCode}`})
        </span>
      </p>
      {!ev.passed ? (
        <p data-slot="sandbox-check-warning" className="m-0 text-fg-muted">
          Warning: the configuration did not pass its check. The plan can still be approved.
        </p>
      ) : null}
      {ev.excerpt !== "" ? (
        <details data-slot="sandbox-check-excerpt">
          <summary className="cursor-pointer text-fg-muted">Output</summary>
          <pre className="m-0 mt-1 max-h-64 overflow-auto rounded-md bg-bg-sunken p-2 font-mono text-sm break-all whitespace-pre-wrap">
            {ev.excerpt}
          </pre>
        </details>
      ) : null}
    </div>
  );
}

/** The sandbox checks among a plan's previews, as one result each; nothing when there are none. */
export function SandboxCheckSummary({
  previews,
  className,
}: {
  previews: readonly DeployPreview[] | undefined;
  className?: string;
}) {
  const checks = (previews ?? []).filter((p) => p.kind === "sandbox-check");
  if (checks.length === 0) return null;
  return (
    <div data-slot="sandbox-checks" className={cn("flex flex-col gap-2", className)}>
      {checks.map((p) => (
        <SandboxCheckResult key={p.sandbox?.recipe ?? p.error ?? "check"} preview={p} />
      ))}
    </div>
  );
}

function PreviewBody({ preview }: { preview: DeployPreview }) {
  if (preview.kind === "sandbox-check") return <SandboxCheckResult preview={preview} />;
  if (!preview.ok) {
    return (
      <p
        role="status"
        data-slot="preview-failed"
        className="m-0 rounded-md border border-border bg-bg-sunken p-2 text-sm"
      >
        This preview could not be made{preview.error ? `: ${preview.error}` : ""}. The plan can
        still be approved; the failure is part of what you are deciding on.
      </p>
    );
  }
  if (preview.kind === "record-table") return <RecordTable text={preview.text} />;
  if (preview.kind === "iac-plan") return <IacTable text={preview.text} />;
  const asDiff = preview.kind !== "dry-run" ? parseUnifiedDiff(preview.text) : null;
  if (asDiff && asDiff.files.length > 0) {
    return (
      <div className="flex flex-col gap-2">
        {asDiff.notes.map((n) => (
          <p key={n} className="m-0 text-sm text-fg-muted">
            {n}
          </p>
        ))}
        {asDiff.files.map((f) => (
          <DiffView key={f.file} file={f.file} hunks={f.hunks} />
        ))}
      </div>
    );
  }
  return (
    <pre
      data-slot="preview-text"
      className="m-0 max-h-96 overflow-auto rounded-md bg-bg-sunken p-2 font-mono text-sm break-all whitespace-pre-wrap"
    >
      {preview.text === "" ? "The preview is empty." : preview.text}
    </pre>
  );
}

/**
 * The previews a stack plan carries (spec 058): each the runner and the core could make, each
 * under its own heading with where it comes from. A preview that failed is shown as the failure,
 * in its place. Text is already redacted by the server.
 */
export function PlanPreviews({
  previews,
  className,
}: {
  previews: readonly DeployPreview[];
  className?: string;
}) {
  if (previews.length === 0) return null;
  return (
    <section data-slot="plan-previews" className={cn("flex flex-col gap-3", className)}>
      <h3 className="m-0 text-sm font-semibold text-fg-muted">Previews</h3>
      {previews.map((p) => (
        <section
          key={`${p.kind}:${p.sandbox?.recipe ?? ""}`}
          data-slot="plan-preview"
          data-kind={p.kind}
          data-ok={p.ok ? "true" : "false"}
          aria-label={PREVIEW_TITLE[p.kind]}
          className="flex flex-col gap-1.5"
        >
          <h4 className="m-0 text-sm font-medium">{PREVIEW_TITLE[p.kind]}</h4>
          <p className="m-0 text-sm text-fg-muted">{PREVIEW_NOTE[p.kind]}</p>
          <PreviewBody preview={p} />
          {p.truncated ? (
            <p data-slot="preview-truncated" className="m-0 text-sm text-fg-muted">
              This preview was cut at 200 KB.
            </p>
          ) : null}
        </section>
      ))}
    </section>
  );
}
