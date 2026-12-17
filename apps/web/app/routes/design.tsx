import type { DisplayPart, TimelineEventView } from "@infra-plane/contracts";
import { Conversation } from "@infra-plane/ui/components/ai/conversation";
import { Message, MessageContent } from "@infra-plane/ui/components/ai/message";
import {
  PromptInput,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
} from "@infra-plane/ui/components/ai/prompt-input";
import { ActorTag } from "@infra-plane/ui/components/ds/actor-tag";
import { AuditRow, IntegrityBanner } from "@infra-plane/ui/components/ds/audit-row";
import {
  BackupFlagBadge,
  SourceCheckBadge,
  SourceCheckHead,
  VerificationBadge,
} from "@infra-plane/ui/components/ds/backup-badges";
import { BackupRow } from "@infra-plane/ui/components/ds/backup-row";
import { BlastRadiusList } from "@infra-plane/ui/components/ds/blast-radius-list";
import { CitationChip, type CitationState } from "@infra-plane/ui/components/ds/citation-chip";
import { Confirmation } from "@infra-plane/ui/components/ds/confirmation";
import { ContextChip } from "@infra-plane/ui/components/ds/context-chip";
import { ConversationRail } from "@infra-plane/ui/components/ds/conversation-rail";
import { CountText } from "@infra-plane/ui/components/ds/count-text";
import { CoverageCell } from "@infra-plane/ui/components/ds/coverage-cell";
import { type DiffHunk, DiffView } from "@infra-plane/ui/components/ds/diff-view";
import { DisplayBlock } from "@infra-plane/ui/components/ds/display-blocks";
import { EffectMark } from "@infra-plane/ui/components/ds/effect-mark";
import { LogStream } from "@infra-plane/ui/components/ds/log-stream";
import {
  PlanBlock,
  PlanBlockCompact,
  type PlanBlockCurrent,
  PlanRow,
} from "@infra-plane/ui/components/ds/plan-block";
import { PlanCard } from "@infra-plane/ui/components/ds/plan-card";
import { ProofForm } from "@infra-plane/ui/components/ds/proof-form";
import { ProvenanceMark, SourcesDisagreeMark } from "@infra-plane/ui/components/ds/provenance";
import { RunToolRow } from "@infra-plane/ui/components/ds/run-tool-row";
import { SizeTrend } from "@infra-plane/ui/components/ds/size-trend";
import { StaleMarker } from "@infra-plane/ui/components/ds/stale-marker";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { SuggestionChip } from "@infra-plane/ui/components/ds/suggestion-chip";
import {
  groupTimelineEvents,
  TimelineIncidentGroup,
  TimelineRow,
} from "@infra-plane/ui/components/ds/timeline-row";
import { StepsLine, type ToolStep } from "@infra-plane/ui/components/ds/tool-steps";
import { Wordmark, WordmarkMark } from "@infra-plane/ui/components/ds/wordmark";
import { Label } from "@infra-plane/ui/components/ui/label";
import {
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import {
  auditEntries,
  backupRecent,
  backupSubjects,
  blastRadiusIncomplete,
  blastRadiusNone,
  blastRadiusSix,
  chatAnswered,
  chatDrillSteps,
  chatPlanCompact,
  chatPlanDrill,
  chatPlanFull,
  chatPlanRow,
  chatQuestion,
  chatRailItems,
  chatStreaming,
  confirmationPending,
  logLines,
  planApplied,
  planBackup,
  planReboot,
  planRollback,
} from "@infra-plane/ui/lib/fixtures";
import { TimeFormatContext } from "@infra-plane/ui/lib/format";
import { type Family, STATES } from "@infra-plane/ui/lib/states";
import { useId, useState } from "react";
import { TurnView } from "~/components/qa-conversation";
import type { TurnState } from "~/lib/qa-turn";
import type { Route } from "./+types/design";

export function meta(_: Route.MetaArgs) {
  return [{ title: "Design system - infra-plane" }];
}

// A fixed clock keeps the gallery deterministic: the same screen, every load, in both themes.
// Server and browser must format times alike, or React reports a hydration mismatch.
const TIME_FORMAT = { locale: "en-US", timeZone: "UTC" };

const NOW = Date.parse("2026-12-09T12:05:00Z");
const CONFIRMED = "2026-12-09T11:50:00Z";

const FAMILIES = [...new Set(STATES.map((s) => s.family))] as Family[];

/** Renders its children once per theme. Tokens resolve from the nearest `data-theme`. */
function Themed({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid gap-4">
      {(["light", "dark"] as const).map((theme) => (
        <div
          key={theme}
          data-theme={theme}
          data-testid={`frame-${theme}`}
          className="relative rounded-lg border border-border-strong bg-bg p-5 text-fg"
        >
          <span className="absolute -top-2.5 left-3.5 bg-bg px-1.5 text-micro font-medium tracking-wider text-fg-muted uppercase">
            {theme}
          </span>
          {children}
        </div>
      ))}
    </div>
  );
}

function Section({
  id,
  title,
  lede,
  children,
}: {
  id: string;
  title: string;
  lede: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="space-y-3">
      <div>
        <h2 id={`${id}-h`} className="text-lg font-semibold">
          {title}
        </h2>
        <p className="text-fg-muted">{lede}</p>
      </div>
      <Themed>{children}</Themed>
    </section>
  );
}

function StateMatrix() {
  return (
    <div className="grid grid-cols-[130px_1fr] items-center gap-x-4 gap-y-2.5">
      {FAMILIES.map((family) => (
        <div key={family} className="contents">
          <div className="text-sm font-medium text-fg-muted">{family}</div>
          <div className="flex flex-wrap items-center gap-2">
            {STATES.filter((s) => s.family === family).map((s) => (
              <StatusBadge key={s.state} family={family} state={s.state} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function PlanDemos() {
  const [said, setSaid] = useState("");
  return (
    <div className="grid gap-4">
      <PlanCard
        plan={planRollback}
        nowMs={NOW}
        onApprove={(v) =>
          setSaid(`Approve called with plan version ${v}. The gallery sends nothing.`)
        }
        onReject={() => setSaid("Reject called. The gallery sends nothing.")}
      />
      <PlanCard
        plan={planReboot}
        nowMs={NOW}
        onApprove={(v) =>
          setSaid(`Approve called with plan version ${v}. The gallery sends nothing.`)
        }
      />
      <PlanCard plan={planApplied} nowMs={NOW} />
      {said ? (
        <p role="status" className="text-sm text-fg-muted">
          {said}
        </p>
      ) : null}
    </div>
  );
}

function BackupDemo() {
  const [said, setSaid] = useState("");
  return (
    <div className="grid gap-4">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Subject</TableHead>
            <TableHead>Kind</TableHead>
            <TableHead>Last backup</TableHead>
            <SourceCheckHead />
            <TableHead>Size</TableHead>
            <TableHead>Flags</TableHead>
            <TableHead>Restore proof</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {backupSubjects.map((row) => (
            <BackupRow key={row.subject.key} row={row} nowMs={NOW} />
          ))}
        </TableBody>
      </Table>
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            "no-backup",
            "restore-failed",
            "verification-failed",
            "overdue",
            "unscheduled",
            "size-drop",
            "unproven",
            "proof-stale",
          ] as const
        ).map((f) => (
          <BackupFlagBadge key={f} flag={f} />
        ))}
        <VerificationBadge verification={{ state: "unverified", reason: null, checkedAt: null }} />
        {(["verified", "failed", "pending", "unverified"] as const).map((state) => (
          <SourceCheckBadge key={state} verification={{ state, reason: null, checkedAt: null }} />
        ))}
        <SizeTrend sizes={[10, 11, 12, 6].map((g) => g * 1024 ** 3)} />
      </div>
      <PlanCard plan={planBackup} nowMs={NOW} />
      <ProofForm
        backups={backupRecent}
        onSubmit={() => setSaid("Record called. The gallery sends nothing.")}
      />
      {said ? (
        <p role="status" className="text-sm text-fg-muted">
          {said}
        </p>
      ) : null}
    </div>
  );
}

const timelineDemo: TimelineEventView[] = [
  {
    id: "g1",
    at: "2026-12-09T11:58:00Z",
    kind: "change.applied",
    actor: { kind: "operator", subject: "ada", issuer: "https://idp.example.internal" },
    via: "assistant",
    summary: "Applied change on vm-example-01: failed",
    entity: "vm:101",
    outcome: "failed",
    link: "/plans/plan-demo-0001",
    source: "audit",
  },
  {
    id: "g2",
    at: "2026-12-09T11:40:00Z",
    kind: "backup.run",
    actor: { kind: "system" },
    via: null,
    summary: "Backup of vm-example-01 is running",
    entity: "vm:101",
    outcome: "running",
    link: "/backups/vm%3A9001",
    source: "backups",
  },
  {
    id: "g3",
    at: "2026-12-09T10:12:00Z",
    kind: "plan.proposed",
    actor: { kind: "agent", keyId: "key-example" },
    via: null,
    summary: "Proposed reboot of node:pve-example-01",
    entity: "node:pve-example-01",
    outcome: null,
    link: "/plans/plan-demo-0002",
    source: "audit",
  },
  {
    id: "g4",
    at: "2026-12-08T09:00:00Z",
    kind: "agent-key.created",
    actor: { kind: "operator", subject: "ada", issuer: "https://idp.example.internal" },
    via: null,
    summary: "Created agent key key-example",
    entity: null,
    outcome: "unknown",
    link: null,
    source: "audit",
  },
];

/** The incident group row (spec 066 D8): an incident's events under one header. */
const incidentGroupDemo: TimelineEventView[] = [
  {
    id: "i1",
    at: "2026-12-09T12:20:00Z",
    kind: "incident",
    actor: { kind: "operator", subject: "ada", issuer: "https://idp.example.internal" },
    via: null,
    summary: "Incident acknowledged: demo-web is down",
    entity: "vm:101",
    outcome: null,
    link: "/incidents/01930000-0000-7000-8000-000000000001",
    source: "incidents",
    incident: {
      id: "01930000-0000-7000-8000-000000000001",
      title: "demo-web is down",
      link: "/incidents/01930000-0000-7000-8000-000000000001",
    },
  },
  {
    id: "i2",
    at: "2026-12-09T12:05:00Z",
    kind: "alert.fired",
    actor: { kind: "system" },
    via: null,
    summary: "Alert HttpDown fired on vm:101",
    entity: "vm:101",
    outcome: null,
    link: "/inbox/alert.group%3Agroup-1",
    source: "alerts",
    incident: {
      id: "01930000-0000-7000-8000-000000000001",
      title: "demo-web is down",
      link: "/incidents/01930000-0000-7000-8000-000000000001",
    },
  },
];

function AuditDemo({ broken }: { broken: boolean }) {
  return (
    <div className="grid gap-3">
      <IntegrityBanner
        result={
          broken
            ? {
                intact: false,
                firstBrokenSeq: 43,
                reason: "hash does not match the stored chain",
              }
            : { intact: true }
        }
      />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>#</TableHead>
            <TableHead>Time</TableHead>
            <TableHead>Actor</TableHead>
            <TableHead>Surface</TableHead>
            <TableHead>Tool</TableHead>
            <TableHead>Target</TableHead>
            <TableHead>Outcome</TableHead>
            <TableHead>Plan</TableHead>
            <TableHead>Hash</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {auditEntries.map((entry) => (
            <AuditRow key={entry.id} entry={entry} broken={broken && entry.seq === 43} />
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

const longLog = Array.from({ length: 2000 }, (_, i) => ({
  step: i < 1000 ? 0 : 1,
  n: i % 1000,
  text: `demo-vm 9002 progress ${i} of 2000, node-a, 198.51.100.${(i % 200) + 10}`,
  at: new Date(Date.parse("2026-12-09T12:00:00Z") + i * 1000).toISOString(),
}));

const CITATIONS: { state: CitationState; handle: string; text: string }[] = [
  {
    state: "supported",
    handle: "demo-runbook#1",
    text: "A reboot restarts the VM and it is running again",
  },
  { state: "unsupported", handle: "demo-runbook#9", text: "the guest agent restarts first" },
  { state: "checking", handle: "demo-net#1", text: "the 203.0.113.0/24 pool is unrelated" },
  { state: "stale", handle: "demo-runbook#2", text: "a rollback replaces the current state" },
  { state: "not-verified", handle: "demo-runbook#3", text: "the judge did not finish in time" },
];

function CitationDemo() {
  return (
    <p className="max-w-[66ch] text-md leading-[1.7]">
      {CITATIONS.map((c, i) => (
        <span key={c.handle}>
          {c.text}{" "}
          <CitationChip
            handle={c.handle}
            state={c.state}
            snippet={`Excerpt from ${c.handle}: restart demo-web with vm.reboot after a config change.`}
            source="runbooks/demo-web.md"
            version={`v${14 - i}`}
            updatedAt="2026-12-08T09:00:00Z"
            href="https://docs.example.internal/runbooks/demo-web"
          />
          {i < CITATIONS.length - 1 ? "; " : "."}
        </span>
      ))}
    </p>
  );
}

/** Spec 069: the Provenance family after a sentence's chips, and the disagreement mark that opens both excerpts. */
function ProvenanceDemo() {
  const a = {
    handle: "demo-runbook#1",
    source: "runbooks/demo-web.md: Restart",
    version: "v14",
    updatedAt: "2026-12-01T09:00:00Z",
    kind: "document" as const,
    snippet: "demo-web listens on port 8080.",
  };
  const b = {
    handle: "demo-live#1",
    source: "demo-live: get_vm",
    version: "live",
    updatedAt: "2026-12-09T10:00:00Z",
    kind: "live" as const,
    snippet: "demo-web listens on port 9090.",
  };
  return (
    <div className="grid max-w-[66ch] gap-2 text-md leading-[1.7]" data-slot="provenance-demo">
      <p>
        A runbook says it <ProvenanceMark value="documented" />
      </p>
      <p>
        Live state says it <ProvenanceMark value="observed" />
      </p>
      <p>
        The assistant reasoned it from the cited facts <ProvenanceMark value="inferred" />
      </p>
      <p>
        The runbook says 8080 and live state says 9090 <ProvenanceMark value="observed" />
        <SourcesDisagreeMark a={a} b={b} live="demo-live#1" />
      </p>
    </div>
  );
}

/** A turn as the screen builds it, from fixture sentences. No answer id: the gallery fetches nothing. */
function chatTurn(state: "answered" | "streaming"): TurnState {
  return {
    key: `gallery-${state}`,
    question: chatQuestion,
    answerId: null,
    turn: 1,
    searched: ["docs", "hypervisor"],
    timedOut: [],
    failed: [],
    sentences: state === "answered" ? chatAnswered : chatStreaming,
    abstain: null,
    retracted: 0,
    error: null,
    cutOff: false,
    status: state === "answered" ? "done" : "streaming",
  };
}

/** The History rail layout from the patterns: rail, conversation, docked prompt. */
function ChatDemo({ state }: { state: "answered" | "streaming" }) {
  // useId is stable between the server and the browser, so the label stays hydration-safe.
  const fieldId = useId();
  return (
    <div className="grid h-[34rem] grid-cols-[15.5rem_minmax(0,1fr)] overflow-hidden rounded-lg border border-border">
      <div className="flex min-h-0 flex-col border-r bg-bg-sidebar">
        <ConversationRail
          items={chatRailItems}
          currentId="c1"
          newHref="#chat"
          allHref="#chat"
          renderLink={({ href, children, ...rest }) => (
            <a href={href} {...rest}>
              {children}
            </a>
          )}
        />
      </div>
      <div className="flex min-h-0 min-w-0 flex-col bg-bg-panel">
        <Conversation label={`Conversation, ${state}`}>
          <div className="mx-auto w-full max-w-2xl px-4 py-4">
            <Message from="assistant">
              <MessageContent className="max-w-none">
                <TurnView turn={chatTurn(state)} />
              </MessageContent>
            </Message>
          </div>
        </Conversation>
        <div className="flex-none border-t py-3">
          <PromptInput
            className="mx-auto w-full max-w-2xl px-4"
            onSubmit={(e) => e.preventDefault()}
          >
            <Label htmlFor={fieldId}>Ask a follow-up</Label>
            <PromptInputTextarea
              id={fieldId}
              className="field-sizing-content max-h-40 min-h-14 resize-none"
              placeholder="How do I restart vm-example-01?"
            />
            <PromptInputFooter>
              <p className="text-sm text-fg-muted">Ctrl or Cmd+Enter to send</p>
              <PromptInputSubmit disabled>Ask</PromptInputSubmit>
            </PromptInputFooter>
          </PromptInput>
        </div>
      </div>
    </div>
  );
}

const TOOL_STEPS: ToolStep[] = [
  {
    callId: "call-1",
    operation: "list_vms",
    arguments: { node: "node-example-01" },
    state: "succeeded",
    durationMs: 38,
    summary: "4 VMs on node-example-01",
    handle: "S1",
  },
  {
    callId: "call-2",
    operation: "get_vm",
    arguments: { node: "node-example-01", vmid: 9001 },
    state: "succeeded",
    durationMs: 1250,
    summary: "vm-example-01 is running",
    handle: "S2",
    rawResult:
      '{"vm":{"vmid":9001,"name":"vm-example-01","node":"node-example-01","status":"running"}}',
  },
  {
    callId: "call-3",
    operation: "get_task_log",
    arguments: { upid: "UPID:node-example-01:0000" },
    state: "refused",
    durationMs: 3,
    summary: "Not allowed for this actor",
    handle: null,
  },
  {
    callId: "call-4",
    operation: "get_backup_subject",
    arguments: { subject: "vm-example-01" },
    state: "running",
    durationMs: null,
    summary: null,
    handle: null,
  },
];

function AssistChipsDemo() {
  return (
    <div className="grid max-w-md gap-4">
      <div className="flex flex-wrap gap-2">
        <EffectMark effect="ui" />
        <EffectMark effect="record" />
        <EffectMark effect="change" />
        <EffectMark effect="run" />
      </div>
      <div className="grid gap-1.5">
        <SuggestionChip text="Summarise what cannot wait" effect="read" onPick={() => {}} />
        <SuggestionChip text="Show only the backup items" effect="ui" onPick={() => {}} />
        <SuggestionChip
          text="Snooze the drift item until Monday"
          effect="record"
          onPick={() => {}}
        />
        <SuggestionChip text="Draft plans for the backup items" effect="change" onPick={() => {}} />
      </div>
      <div className="flex flex-wrap gap-1.5">
        <SuggestionChip pill text="Show only one VM" effect="ui" onPick={() => {}} />
      </div>
      <div className="flex flex-wrap gap-2">
        <ContextChip label="item: Disk pressure on vm-example-03" onRemove={() => {}} />
        <ContextChip fallback label="whole realm, not this view" onRestore={() => {}} />
      </div>
    </div>
  );
}

function RunPillsDemo() {
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {STATES.filter((s) => s.family === "Run").map((s) => (
          <StatusBadge key={s.state} family="Run" state={s.state} />
        ))}
        {STATES.filter((s) => s.family === "Hypothesis").map((s) => (
          <StatusBadge key={s.state} family="Hypothesis" state={s.state} />
        ))}
      </div>
      <div className="grid max-w-2xl gap-1 rounded-md border border-border bg-bg-sunken py-1">
        <RunToolRow
          n={1}
          call={{
            name: "get_vm",
            arguments: { vmid: 9001 },
            summary: "vm-example-01 is running",
            at: "2026-12-11T10:00:05Z",
            raw: '{"vm":{"vmid":9001,"name":"vm-example-01","status":"running"}}',
          }}
        />
        <RunToolRow
          n={2}
          call={{
            name: "list_backups",
            arguments: { vmid: 9001 },
            summary: null,
            at: "2026-12-11T10:00:07Z",
          }}
        />
      </div>
    </div>
  );
}

function ToolStepsDemo() {
  return (
    <div className="grid max-w-2xl gap-4">
      <StepsLine steps={TOOL_STEPS} />
      <StepsLine steps={TOOL_STEPS} defaultOpen />
    </div>
  );
}

const DISPLAY_FRAME = {
  handle: "S1",
  cap: null,
  fallbackText: "",
  asOf: "2026-12-10T10:00:00.000Z",
};

const DISPLAY_DEMOS: DisplayPart[] = [
  {
    ...DISPLAY_FRAME,
    id: "display-1",
    kind: "table",
    caption: "VMs on node-example-01",
    cap: { shown: 3, total: 1240 },
    openFullSize: "/",
    payload: {
      columns: [
        { key: "vmid", label: "VM", type: "number" },
        { key: "name", label: "Name", type: "text" },
        { key: "status", label: "Status", type: "state" },
      ],
      rows: [
        { vmid: 9001, name: "vm-example-01", status: "running" },
        { vmid: 9002, name: "vm-example-02", status: "stopped" },
        { vmid: 9003, name: "vm-example-03", status: "paused" },
      ],
    },
  },
  {
    ...DISPLAY_FRAME,
    id: "display-2",
    kind: "entity",
    caption: "vm-example-01",
    openFullSize: "/vms/9001",
    payload: {
      kind: "vm",
      name: "vm-example-01",
      placement: "node-example-01",
      pills: [{ label: "status", state: "running" }],
      facts: [
        { label: "VM id", value: 9001 },
        { label: "CPU count", value: 4 },
        { label: "Memory max", value: 8589934592 },
      ],
    },
  },
  {
    ...DISPLAY_FRAME,
    id: "display-3",
    kind: "log",
    caption: "Task log of plan-example-01",
    openFullSize: null,
    payload: {
      lines: [
        { at: "2026-12-10T10:00:01.000Z", text: "starting shutdown of vm-example-01" },
        { at: "2026-12-10T10:00:03.000Z", text: "guest agent answered" },
        { at: "2026-12-10T10:00:09.000Z", text: "task finished OK" },
      ],
    },
  },
  {
    ...DISPLAY_FRAME,
    id: "display-4",
    kind: "steps",
    caption: "Tool calls of this turn",
    openFullSize: null,
    payload: { steps: TOOL_STEPS },
  },
  {
    ...DISPLAY_FRAME,
    id: "display-chart",
    kind: "chart",
    caption: "Backup size of vm-example-01",
    openFullSize: "/backups",
    payload: {
      series: [
        {
          label: "Backup size",
          points: [
            { t: "2026-12-01T00:00:00.000Z", v: 10 * 1024 ** 3 },
            { t: "2026-12-02T00:00:00.000Z", v: 11 * 1024 ** 3 },
            { t: "2026-12-03T00:00:00.000Z", v: 12 * 1024 ** 3 },
            { t: "2026-12-04T00:00:00.000Z", v: 6 * 1024 ** 3 },
          ],
        },
        {
          label: "Week before",
          points: [
            { t: "2026-12-01T00:00:00.000Z", v: 9 * 1024 ** 3 },
            { t: "2026-12-02T00:00:00.000Z", v: 10 * 1024 ** 3 },
            { t: "2026-12-03T00:00:00.000Z", v: 10 * 1024 ** 3 },
            { t: "2026-12-04T00:00:00.000Z", v: 11 * 1024 ** 3 },
          ],
        },
      ],
      threshold: { label: "Quota", value: 20 * 1024 ** 3 },
      unit: "bytes",
      lastValueText: "6442450944 bytes",
      table: {
        columns: [
          { key: "t", label: "Time", type: "time" },
          { key: "v", label: "Size (bytes)", type: "number" },
        ],
        rows: [{ t: "2026-12-04T00:00:00.000Z", v: 6 * 1024 ** 3 }],
      },
    },
  },
  {
    ...DISPLAY_FRAME,
    id: "display-stat",
    kind: "stat",
    caption: "VMs by state on node-example-01",
    openFullSize: null,
    payload: {
      stats: [
        { label: "running", value: 7 },
        { label: "stopped", value: 2 },
        { label: "paused", value: 1 },
        { label: "other", value: 1200 },
      ],
    },
  },
  {
    ...DISPLAY_FRAME,
    id: "display-diff",
    kind: "diff",
    caption: "vm-example-01, then and now",
    openFullSize: "/vms/9001",
    payload: {
      left: { label: "vm-example-01 at 10:00", handle: "S1", asOf: "2026-12-10T10:00:00.000Z" },
      right: { label: "vm-example-01 at 11:00", handle: "S2", asOf: "2026-12-10T11:00:00.000Z" },
      lines: [
        { sign: "-", key: "status", value: "running", text: "- status: running" },
        { sign: "+", key: "status", value: "stopped", text: "+ status: stopped" },
        { sign: "-", key: "uptime", value: 86400, text: "- uptime: 86400" },
        { sign: "+", key: "uptime", value: 0, text: "+ uptime: 0" },
      ],
      unchanged: 11,
    },
  },
  {
    ...DISPLAY_FRAME,
    id: "display-diagram",
    kind: "diagram",
    caption: "node-example-01 and its VMs",
    openFullSize: null,
    payload: {
      nodes: [
        { id: "n1", label: "node-example-01", kind: "node" },
        { id: "v1", label: "vm-example-01", kind: "vm", state: "running" },
        { id: "v2", label: "vm-example-02", kind: "vm", state: "stopped" },
        { id: "v3", label: "vm-example-03", kind: "vm", state: "paused" },
      ],
      edges: [
        { from: "n1", to: "v1", label: "hosts" },
        { from: "n1", to: "v2", label: "hosts" },
        { from: "n1", to: "v3", label: "hosts" },
      ],
      direction: "LR",
    },
  },
  {
    ...DISPLAY_FRAME,
    id: "display-5",
    kind: "heatmap",
    caption: "A kind this page does not know",
    fallbackText: "Row one: 3\nRow two: 5",
    openFullSize: null,
    payload: { cells: [] },
  },
];

const GALLERY_ACTOR = { kind: "operator", name: "demo-operator" } as const;

function PlanInChatDemo() {
  const noop = () => undefined;
  const drill = chatPlanDrill;
  const approval = {
    id: "approval-demo-1",
    version: 1,
    createdAt: "2026-12-09T12:04:00Z",
    planId: drill.planId,
    decision: "approve",
    operator: {
      subject: "demo-operator",
      issuer: "https://idp.example.internal",
      displayName: "demo-operator",
    },
    planVersion: 1,
    decidedAt: "2026-12-09T12:04:00Z",
    via: "chat",
  } as const;
  const props = { nowMs: NOW, onApprove: noop, onReject: noop };
  const at = (current: PlanBlockCurrent) => ({ ...props, plan: drill, current });
  const base = { version: 1, approval: null } as const;
  return (
    <div className="grid max-w-xl gap-4" data-slot="plan-block-states">
      <PlanBlock {...props} plan={drill} onApproveAndRun={noop} />
      <PlanBlock {...at({ ...base, status: "pending" })} plan={chatPlanFull} />
      <PlanBlock
        {...at({ ...base, status: "approved", approval, steps: chatDrillSteps(0) })}
        onRun={noop}
      />
      <PlanBlock
        {...at({ ...base, status: "applying", approval, steps: chatDrillSteps(2, true) })}
      />
      <PlanBlock
        {...at({
          ...base,
          status: "applied",
          approval,
          outcome: "succeeded",
          outcomeMessage: "The backup restores and boots.",
          steps: chatDrillSteps(5).map((s, i) => ({
            ...s,
            startedAt: i === 0 ? "2026-12-09T12:00:00Z" : s.startedAt,
            endedAt: i === 4 ? "2026-12-09T12:11:42Z" : s.endedAt,
          })),
        })}
      />
      <PlanBlock
        {...at({ ...base, status: "rejected", approval: { ...approval, decision: "reject" } })}
      />
      <PlanBlock {...at({ ...base, status: "expired" })} />
      <PlanBlock {...at({ ...base, status: "invalid" })} />
      <PlanRow plan={chatPlanRow} />
      <PlanBlockCompact plan={chatPlanCompact} />
    </div>
  );
}

function BlastRadiusDemo() {
  return (
    <div className="grid max-w-xl gap-4">
      <BlastRadiusList radius={blastRadiusSix} />
      <BlastRadiusList radius={blastRadiusSix} collapseAfter={5} />
      <BlastRadiusList radius={blastRadiusIncomplete} />
      <BlastRadiusList radius={blastRadiusNone} />
    </div>
  );
}

function ConfirmationDemo() {
  const noop = () => undefined;
  const props = { actor: GALLERY_ACTOR, nowMs: NOW, onConfirm: noop, onCancel: noop, onUndo: noop };
  return (
    <div className="grid max-w-xl gap-4">
      <Confirmation confirmation={confirmationPending} {...props} />
      <Confirmation
        confirmation={{
          ...confirmationPending,
          state: "confirmed",
          canUndo: true,
          reason: "noisy",
        }}
        {...props}
      />
      <Confirmation confirmation={{ ...confirmationPending, state: "undone" }} {...props} />
      <Confirmation confirmation={{ ...confirmationPending, state: "cancelled" }} {...props} />
    </div>
  );
}

function DisplayBlocksDemo() {
  return (
    <div className="grid gap-4">
      <div className="grid max-w-xl gap-4">
        {DISPLAY_DEMOS.map((d) => (
          <DisplayBlock key={d.id} part={d} />
        ))}
      </div>
      <p className="m-0 text-sm text-fg-muted">
        The same four phase 2 blocks at the assistant panel width (400 px):
      </p>
      <div className="grid w-[400px] max-w-full gap-4" data-slot="display-blocks-narrow">
        {DISPLAY_DEMOS.filter((d) => ["chart", "stat", "diff", "diagram"].includes(d.kind)).map(
          (d) => (
            <DisplayBlock key={`narrow-${d.id}`} part={d} />
          ),
        )}
      </div>
    </div>
  );
}

function StaleDemo() {
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge family="VM" state="running" stale={{ confirmedAt: CONFIRMED, nowMs: NOW }} />
        <StatusBadge family="VM" state="stopped" stale={{ confirmedAt: null, nowMs: NOW }} />
        <StaleMarker confirmedAt={CONFIRMED} nowMs={NOW} />
        <StatusBadge family="Marker" state="stale-data" />
      </div>
      <div className="rounded-md border border-border">
        <div className="flex items-center gap-3 border-b border-border bg-bg-sunken px-3 py-2 text-fg-muted italic">
          <span>demo-web</span>
          <span className="mono not-italic">9001</span>
          <StatusBadge family="VM" state="running" stale={{ confirmedAt: CONFIRMED, nowMs: NOW }} />
          <span className="not-italic">no write actions while stale</span>
        </div>
        <div className="flex items-center gap-3 px-3 py-2">
          <span className="font-medium">demo-db</span>
          <span className="mono">9002</span>
          <StatusBadge family="VM" state="running" />
        </div>
      </div>
    </div>
  );
}

const DIFF_HUNKS: DiffHunk[] = [
  {
    header: "@@ -12,7 +12,7 @@ zone example.internal",
    lines: [
      { kind: "context", text: "  www    IN A     192.0.2.10" },
      { kind: "context", text: "  api    IN A     192.0.2.11" },
      { kind: "removed", text: "  db     IN A     192.0.2.20" },
      { kind: "removed", text: "  db-ro  IN CNAME db.example.internal." },
      { kind: "added", text: "  db     IN A     192.0.2.21" },
      { kind: "added", text: "  db-ro  IN CNAME db-new.example.internal." },
      { kind: "context", text: "  mail   IN MX 10 mx.example.internal." },
    ],
  },
];

function DiffDemo() {
  return (
    <div className="grid gap-4">
      <DiffView file="zones/example.internal.zone" hunks={DIFF_HUNKS} />
      <DiffView file="zones/empty.example.internal.zone" hunks={[]} />
    </div>
  );
}

function CountDemo() {
  const items = (n: number) => `${n} items need you`;
  return (
    <div className="flex flex-wrap items-center gap-6">
      <a href="/design#counts" className="text-fg-accent underline">
        <CountText label="Inbox" count={8} describe={items} />
      </a>
      <a href="/design#counts" className="text-fg-accent underline">
        <CountText label="Plans" count={2} describe={(n) => `${n} plans await approval`} />
      </a>
      <a href="/design#counts" className="text-fg-accent underline">
        <CountText label="Agents" count={0} describe={(n) => `${n} agents need you`} />
      </a>
    </div>
  );
}

function BackupFlagFamily() {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {STATES.filter((s) => s.family === "Backup flag").map((s) => (
        <StatusBadge key={s.state} family="Backup flag" state={s.state} />
      ))}
    </div>
  );
}

function DriftFamily() {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {STATES.filter((s) => s.family === "Drift").map((s) => (
        <StatusBadge key={s.state} family="Drift" state={s.state} />
      ))}
    </div>
  );
}

function ExpiryFamily() {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {STATES.filter((s) => s.family === "Expiry").map((s) => (
        <StatusBadge key={s.state} family="Expiry" state={s.state} />
      ))}
    </div>
  );
}

function SecretFamily() {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {STATES.filter((s) => s.family === "Secret").map((s) => (
        <StatusBadge key={s.state} family="Secret" state={s.state} />
      ))}
    </div>
  );
}

function NetworkFamily() {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {STATES.filter((s) => s.family === "Network").map((s) => (
        <StatusBadge key={s.state} family="Network" state={s.state} />
      ))}
    </div>
  );
}

function EngineFamilies() {
  return (
    <div className="space-y-3">
      {(["Engine", "Capability"] as const).map((family) => (
        <div key={family} className="flex flex-wrap items-center gap-2">
          {STATES.filter((s) => s.family === family).map((s) => (
            <StatusBadge key={s.state} family={family} state={s.state} />
          ))}
        </div>
      ))}
    </div>
  );
}

function IncidentFamily() {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {STATES.filter((s) => s.family === "Incident").map((s) => (
        <StatusBadge key={s.state} family="Incident" state={s.state} />
      ))}
    </div>
  );
}

function CoverageDemo() {
  const rows: {
    column: string;
    family: string;
    state: string;
    label: string;
    reason?: string;
  }[] = [
    { column: "Documented", family: "coverage", state: "covered", label: "covered" },
    { column: "Image-pinned", family: "coverage", state: "gap", label: "gap" },
    {
      column: "Restore-tested",
      family: "coverage",
      state: "not-applicable",
      label: "not applicable",
      reason: "backups not needed: stateless",
    },
    { column: "Backed up", family: "backup-flag", state: "no-backup", label: "no backup" },
    { column: "Monitored", family: "check", state: "up", label: "up" },
  ];
  return (
    <div className="flex flex-wrap items-center gap-6">
      <div className="flex flex-wrap items-center gap-2">
        {STATES.filter((s) => s.family === "Coverage").map((s) => (
          <StatusBadge key={s.state} family="Coverage" state={s.state} />
        ))}
      </div>
      <div className="flex items-center gap-2" data-testid="coverage-cells">
        {rows.map((r) => (
          <CoverageCell key={r.column} {...r} href="/design#coverage" />
        ))}
        <CoverageCell
          column="Image-pinned"
          family="coverage"
          state="gap"
          label="gap"
          href="/design#coverage"
          highlight
        />
      </div>
    </div>
  );
}

function MonoDemo() {
  const rows: [string, string][] = [
    ["URN", "urn:infra-plane:vm:fake:node-a:9002"],
    ["Hash", "2ac4a9e07b31d5f268a0b9c7d1e3f45a6b0000"],
    [
      "Tool call",
      'plan_change {"action":"snapshot.rollback","vmid":9002,"params":{"name":"before-upgrade"}}',
    ],
    ["Digits", "0123456789 0O 1lI 9001 9002"],
  ];
  return (
    <dl className="grid grid-cols-[110px_1fr] gap-y-2 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-fg-muted">{k}</dt>
          <dd className="mono break-all">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function DesignPage() {
  return (
    <TimeFormatContext value={TIME_FORMAT}>
      <div className="space-y-10 pb-16">
        <header>
          <h1 className="text-2xl font-semibold">Design system: Signal</h1>
          <p className="mt-1 max-w-[78ch] text-fg-muted">
            Every component and state, in both themes, from fixture data only. A greyscale strip
            shows that state differs by lightness and shape, not by hue alone.
          </p>
        </header>

        <Section
          id="states"
          title="State vocabulary"
          lede="Every family and state from the state table. Each pill shows an icon and a label."
        >
          <StateMatrix />
        </Section>

        <Section
          id="state-detail"
          title="State with detail"
          lede="The detail prop adds the raw lock name after the label. The state table stays closed."
        >
          <div className="flex flex-wrap items-center gap-3">
            <StatusBadge family="VM lock" state="locked" detail="backup" />
            <span className="text-sm text-fg-muted">locked, with the lock name backup</span>
          </div>
        </Section>

        <section id="greyscale" aria-labelledby="greyscale-h" className="space-y-3">
          <div>
            <h2 id="greyscale-h" className="text-lg font-semibold">
              Greyscale strip
            </h2>
            <p className="text-fg-muted">
              The same matrix with colour removed. States of one family still differ.
            </p>
          </div>
          <Themed>
            <div data-testid="greyscale" className="grayscale">
              <StateMatrix />
            </div>
          </Themed>
        </section>

        <Section
          id="actors"
          title="Actor tags"
          lede="Operator, agent and anonymous differ by shape and label."
        >
          <div className="flex flex-wrap items-center gap-6">
            <ActorTag kind="operator" name="demo-operator" />
            <ActorTag kind="agent" name="demo-agent" />
            <ActorTag kind="anonymous" />
            <ActorTag
              kind="agent"
              name="demo-agent-with-an-extremely-long-key-name-that-truncates"
            />
          </div>
        </Section>

        <Section
          id="plans"
          title="Plan cards and the approve guard"
          lede="A destructive rollback with the amber band and two-step guard, a one-step reboot, and an applied plan."
        >
          <PlanDemos />
        </Section>

        <Section
          id="backups"
          title="Backups"
          lede="The Backups row, flag and verification badges, the size trend, a backup plan card and the restore proof form."
        >
          <BackupDemo />
        </Section>

        <Section
          id="backup-flags"
          title="Backup flag family"
          lede="The flags in severity order. Verification failed, restore failed, unproven and size drop each have an icon of their own, so no flag shares an icon with a proof pill on another hue."
        >
          <BackupFlagFamily />
        </Section>

        <Section
          id="coverage"
          title="Coverage family and cell"
          lede="Covered, gap and not applicable as pills, then as matrix cells: icon only, the label in the name and the tooltip, one with the highlight outline."
        >
          <CoverageDemo />
        </Section>

        <Section
          id="drift"
          title="Drift family"
          lede="In sync, drifted, missing and unknown: a stack's Declared, On host and Running columns on the Drift report. Drifted and missing share the action hue and differ by icon; unknown is dashed."
        >
          <DriftFamily />
        </Section>

        <Section
          id="expiry"
          title="Expiry family"
          lede="Valid, expiring and expired: a certificate, domain or VPN key against its notice window on the Expiry report, the Health tab and the matrix. Expiring is the action hue, expired is danger; neither relies on colour alone."
        >
          <ExpiryFamily />
        </Section>

        <Section
          id="secret"
          title="Secret family"
          lede="Overdue, due, unmanaged, unknown, no rule and fresh: a secret's rotation state on the Secrets page, worst first. The pill never shows a value, only the name's state."
        >
          <SecretFamily />
        </Section>

        <Section
          id="network"
          title="Network family"
          lede="In sync, changed, missing, extra, unresolved, conflict, unmanaged and unknown: a proxy route or DNS record against what the repository declares, on the Routes and DNS records tabs."
        >
          <NetworkFamily />
        </Section>

        <Section
          id="engines"
          title="Engine and Capability families"
          lede="Engine: reachable, slow, unreachable and not searched yet, from infra-plane's own search calls. Capability: reported, in part, not reported and unknown, from what an adapter says through capabilities(). Both sit on the context engine list and page."
        >
          <EngineFamilies />
        </Section>

        <Section
          id="incident"
          title="Incident family"
          lede="Open, acknowledged and resolved: an incident's state on the Inbox item, the incident page and the Timeline group. Open is the one that needs action."
        >
          <IncidentFamily />
        </Section>

        <Section
          id="diff"
          title="Diff view"
          lede="A change as a file name line and hunks. Removed lines carry a minus mark, strike-through and a hidden word; added lines carry a plus mark and the ok fill. No red or amber."
        >
          <DiffDemo />
        </Section>

        <Section
          id="counts"
          title="Count as text"
          lede="A count beside a link is plain text in the muted ink with tabular numerals. A screen reader hears what is counted."
        >
          <CountDemo />
        </Section>

        <Section
          id="logs"
          title="Log stream"
          lede="A running tail and a finished log of two thousand lines, windowed."
        >
          <div className="grid gap-4">
            <LogStream lines={logLines} running title="Task log (running)" />
            <LogStream lines={longLog} title="Task log (finished)" />
          </div>
        </Section>

        <Section
          id="audit"
          title="Audit rows and the integrity banner"
          lede="An intact chain, and a broken chain with the first broken row highlighted."
        >
          <div className="grid gap-6">
            <AuditDemo broken={false} />
            <AuditDemo broken />
          </div>
        </Section>

        <Section
          id="timeline"
          title="Timeline rows"
          lede="Time, actor with via assistant, kind icon, summary, entity and a link. Failed, running and unknown outcomes use the state pills. An entity with no page is plain text. An incident's events sit together under one group row that links to the incident."
        >
          <ol className="m-0 list-none p-0">
            {groupTimelineEvents([...incidentGroupDemo, ...timelineDemo]).map((entry) =>
              entry.kind === "incident" ? (
                <TimelineIncidentGroup
                  key={`incident:${entry.incident.id}`}
                  incident={entry.incident}
                  events={entry.events}
                />
              ) : (
                <TimelineRow key={entry.event.id} event={entry.event} />
              ),
            )}
          </ol>
        </Section>

        <Section
          id="stale"
          title="Live versus last known"
          lede="Stale data carries the marker and the last-confirmed time. A stale row sits on the sunken fill."
        >
          <StaleDemo />
        </Section>

        <Section
          id="citations"
          title="Citation chips"
          lede="Supported, unsupported, checking and stale. Hover or focus a chip for its card."
        >
          <CitationDemo />
          <ProvenanceDemo />
        </Section>

        <Section
          id="chat"
          title="Chat patterns"
          lede="The Ask screen's History rail layout: Conversation, Message and Prompt Input patterns, the conversation rail, and the line under an answer. An answer with one check still running, and one part-way through its stream."
        >
          <div className="grid gap-6">
            <ChatDemo state="answered" />
            <ChatDemo state="streaming" />
          </div>
        </Section>

        <Section
          id="tool-steps"
          title="Tool steps"
          lede="The steps line under an answer: folded to one line, then open into tool rows with number, capability id, arguments, time, state and result summary. Read calls carry no effect mark."
        >
          <ToolStepsDemo />
        </Section>

        <Section
          id="run-family"
          title="Run pills and run tool rows"
          lede="The Run family follows the A2A task states: a run is submitted, working, waiting for input, then completed, failed or canceled. A run's tool calls use the same tool row, with a clock time instead of a duration."
        >
          <RunPillsDemo />
        </Section>

        <Section
          id="assist-chips"
          title="Suggestion chips, effect marks, context chip"
          lede="Effect marks tell what a suggestion or tool does: reads carry none; the others are neutral tags told apart by their words and icons. The context chip appears for a selection only, and the dashed chip stands in when the view is left out."
        >
          <AssistChipsDemo />
        </Section>

        <Section
          id="display-blocks"
          title="Display blocks"
          lede="The blocks an answer can show under its text: a table, an entity, a log, the tool calls, and the text fallback for a kind this page does not know. One plain bordered region on the panel colour, one column, a cap line when the result was cut, the source as a citation chip, and Open full size."
        >
          <DisplayBlocksDemo />
        </Section>

        <Section
          id="plan-in-chat"
          title="Plan in chat"
          lede="A plan the assistant proposed. The first plan of a turn is the plan block: the plan card in one column, the raw change collapsed to its first lines as key: value, and Approve enabled without opening it (ADR-0080). A further plan is one row that opens in place. A destructive plan is compact: the amber band, the first loss line, and a link, with no approve control."
        >
          <PlanInChatDemo />
        </Section>

        <Section
          id="confirmation"
          title="Confirmation"
          lede="A record write the assistant asked for. Inline, with no border, no fill and no band, so it never reads as a plan. Pending, then the one settled line: confirmed with Undo, undone, or cancelled."
        >
          <ConfirmationDemo />
        </Section>

        <Section
          id="blast-radius"
          title="Blast radius list"
          lede="What a plan takes down with its target: a count, a row per entity with its relation and one sentence, and what is not touched. Collapsed after five rows in chat; a missing source is named."
        >
          <BlastRadiusDemo />
        </Section>

        <Section
          id="wordmark"
          title="Wordmark"
          lede="The planes mark and the wordmark at three sizes. Static files live in /brand."
        >
          <div className="flex flex-wrap items-end gap-8">
            <Wordmark className="text-[66px]" />
            <Wordmark className="text-[22px]" />
            <Wordmark className="text-[15px]" />
            <WordmarkMark className="text-[40px]" />
          </div>
        </Section>

        <Section
          id="mono"
          title="Raw technical text"
          lede="Geist Mono with tabular, slashed-zero numerals."
        >
          <MonoDemo />
        </Section>
      </div>
    </TimeFormatContext>
  );
}
