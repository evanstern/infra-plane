// The hygiene section of the Health tab (spec 048 D6): the state pill and when the facts were
// collected, pending updates, reboot, accounts, SSH keys, and what could not be read. It reads
// the host's hygiene itself, so a tab that has none shows nothing until the read comes back.
import type { HygieneEntityView } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { formatAgo } from "@infra-plane/ui/lib/format";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { getHygieneEntity } from "~/lib/api";
import { HOST_ERROR_TEXT, hygienePill } from "~/lib/hygiene";
import { arrivalScope, useHostPatchPlan } from "./patch-links";

const heading = <h2 className="text-lg font-semibold">Host hygiene</h2>;

export function HygieneSection({ entity, nowMs }: { entity: string; nowMs: number }) {
  const [view, setView] = useState<HygieneEntityView | null>(null);
  useEffect(() => {
    let cancelled = false;
    getHygieneEntity(entity).then(
      (v) => {
        if (!cancelled) setView(v);
      },
      () => {
        // A failed read shows nothing: the rest of the tab stands on its own.
      },
    );
    return () => {
      cancelled = true;
    };
  }, [entity]);
  if (view === null) return null;
  return <HygieneView view={view} nowMs={nowMs} />;
}

const PATCH_DOCS = "docs/host-hygiene.md#5-patching";

/**
 * The patch actions of the Updates block (spec 063 D6): a VM with a patch account offers the
 * two plans, a VM without one says patching is not set up, and a node says to patch by hand.
 */
function PatchActions({ view }: { view: HygieneEntityView }) {
  const [params] = useSearchParams();
  const updates = view.facts?.updates ?? null;
  const isVm = view.entity.startsWith("vm:");
  const vmid = isVm ? Number(view.entity.slice(3)) : null;
  const security = updates?.security ?? 0;
  const pending = updates?.pending ?? 0;
  const patchable = isVm && view.patchable === true;
  const scope = arrivalScope(params);
  // An arrival link plans once, and only what the host could plan by hand: a scope with updates.
  const arrive = patchable && scope !== null && (scope === "security" ? security > 0 : pending > 0);
  const { busy, error, plan } = useHostPatchPlan(vmid, arrive);
  if (!isVm) {
    return <p className="text-sm text-muted-foreground">Patch nodes by hand.</p>;
  }
  if (!patchable) {
    return (
      <p className="text-sm text-muted-foreground">
        Patching is not set up for this host (see{" "}
        <a href={PATCH_DOCS} className="underline underline-offset-2">
          {PATCH_DOCS}
        </a>
        ).
      </p>
    );
  }
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-2">
        {security > 0 ? (
          <Button type="button" disabled={busy} onClick={() => void plan("security")}>
            Plan security updates
          </Button>
        ) : null}
        {pending > 0 ? (
          <Button type="button" variant="outline" disabled={busy} onClick={() => void plan("all")}>
            Plan all updates
          </Button>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function HygieneView({ view, nowMs }: { view: HygieneEntityView; nowMs: number }) {
  if (!view.configured) {
    return (
      <section aria-label="Host hygiene" className="space-y-2">
        {heading}
        <p className="text-sm text-muted-foreground">
          Host hygiene is not configured (see docs/host-hygiene.md).
        </p>
      </section>
    );
  }
  const facts = view.facts;
  const failed = view.lastAttempt?.error ?? null;
  const attempt =
    view.lastAttempt && failed ? (
      <p className="text-sm text-muted-foreground">
        The last collection {formatAgo(view.lastAttempt.at, nowMs)} failed:{" "}
        {HOST_ERROR_TEXT[failed] ?? failed} ({failed}).
      </p>
    ) : null;
  if (facts === null) {
    return (
      <section aria-label="Host hygiene" className="space-y-2">
        {heading}
        <p className="text-sm text-muted-foreground">
          No hygiene facts yet. Add a schedule for Collect host hygiene on{" "}
          <Link to="/agents" className="underline underline-offset-2">
            Automation
          </Link>
          .
        </p>
        {attempt}
      </section>
    );
  }
  return (
    <section aria-label="Host hygiene" className="space-y-4">
      {heading}
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <StatusBadge {...hygienePill(view.state)} />
        <span className="text-muted-foreground">
          collected {formatAgo(facts.collectedAt, nowMs)}
        </span>
      </div>
      {attempt}

      <section aria-label="Updates" className="space-y-1">
        <h3 className="text-sm font-semibold">Updates</h3>
        {facts.updates === null ? (
          <p className="text-sm text-muted-foreground">Not readable.</p>
        ) : (
          <>
            <p className="text-sm">
              {facts.updates.pending} pending, {facts.updates.security} security
            </p>
            {facts.updates.items.length > 0 ? (
              <details>
                <summary className="cursor-pointer text-sm underline-offset-2 hover:underline">
                  Show the {facts.updates.truncated ? "first " : ""}
                  {facts.updates.items.length} updates
                </summary>
                <Table aria-label="Pending updates">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Version</TableHead>
                      <TableHead>Security</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {facts.updates.items.map((u) => (
                      <TableRow key={`${u.name}:${u.version}`}>
                        <TableCell className="mono">{u.name}</TableCell>
                        <TableCell className="mono">{u.version}</TableCell>
                        <TableCell>{u.security ? "yes" : "no"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </details>
            ) : null}
          </>
        )}
        <PatchActions view={view} />
      </section>

      <section aria-label="Reboot" className="space-y-1">
        <h3 className="text-sm font-semibold">Reboot</h3>
        {facts.reboot === null ? (
          <p className="text-sm text-muted-foreground">Not readable.</p>
        ) : facts.reboot.required ? (
          <p className="text-sm">
            Reboot required{facts.reboot.reason ? `: ${facts.reboot.reason}` : ""}
          </p>
        ) : (
          <p className="text-sm">No reboot required</p>
        )}
      </section>

      <section aria-label="Accounts" className="space-y-1">
        <h3 className="text-sm font-semibold">Accounts</h3>
        {facts.accounts === null ? (
          <p className="text-sm text-muted-foreground">Not readable.</p>
        ) : (
          <Table aria-label="Accounts">
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>UID</TableHead>
                <TableHead>Shell</TableHead>
                <TableHead>Password set</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {facts.accounts.map((a) => (
                <TableRow key={a.name}>
                  <TableCell className="mono">{a.name}</TableCell>
                  <TableCell className="mono">{a.uid}</TableCell>
                  <TableCell className="mono">{a.shell}</TableCell>
                  <TableCell>
                    {a.passwordSet === null ? "not readable" : a.passwordSet ? "yes" : "no"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      <section aria-label="SSH keys" className="space-y-1">
        <h3 className="text-sm font-semibold">SSH keys</h3>
        {facts.keys === null ? (
          <p className="text-sm text-muted-foreground">Not readable.</p>
        ) : (
          <Table aria-label="SSH keys">
            <TableHeader>
              <TableRow>
                <TableHead>Fingerprint</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Comment</TableHead>
                <TableHead>Accounts</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {facts.keys.map((k) => (
                <TableRow key={k.fingerprint}>
                  <TableCell className="mono break-all">{k.fingerprint}</TableCell>
                  <TableCell className="mono">{k.type}</TableCell>
                  <TableCell>{k.comment}</TableCell>
                  <TableCell className="mono">{k.accounts.join(", ")}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      {facts.unreadable.length > 0 ? (
        <ul aria-label="Not readable" className="space-y-0.5 text-sm text-muted-foreground">
          {facts.unreadable.map((u) => (
            <li key={`${u.part}:${u.reason}`}>
              Not readable: {u.part}. {u.reason}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
