// Settings → Credentials (spec 115 D6, ADR-0101): which credential-broker adapter serves each
// target kind, where its root secret comes from (a name, never a value), and the ids of the last
// credentials issued and revoked. A credential's value is never read or shown here. Operators only,
// as every Settings page is while the owner role is not in this version.
import type { CredentialRow, CredentialsView } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { formatTime } from "@infra-plane/ui/lib/format";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { getCredentials } from "~/lib/api";
import { COULD_NOT_BE_READ, credentialsState } from "~/lib/settings-states";
import { DetailList, RowDialog, SettingsRow, SettingsRows } from "./settings-row";
import { useReportSettingsSection } from "./settings-shell";

const KIND_LABEL: Record<string, string> = { proxmox: "Proxmox", github: "GitHub" };

const STATE_LABEL: Record<CredentialRow["state"], string> = {
  issued: "In use",
  revoked: "Revoked",
  revoke_failed: "Revoke failed, retrying",
  expired: "Expired",
};

/** "in 23 days", "in 4 hours", "in 12 minutes". */
function inWords(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `in ${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `in ${hours} ${hours === 1 ? "hour" : "hours"}`;
  const days = Math.round(hours / 24);
  return `in ${days} days`;
}

/** "3 issued, next expires in 23 days" (spec 164 D3). */
export function credentialRowState(kind: string, recent: CredentialRow[], nowMs: number): string {
  const mine = recent.filter((r) => r.kind === kind);
  if (mine.length === 0) return "None issued.";
  const next = mine
    .filter((r) => r.state === "issued" && Date.parse(r.expiresAt) > nowMs)
    .map((r) => Date.parse(r.expiresAt))
    .sort((x, y) => x - y)[0];
  const base = `${mine.length} issued`;
  return next === undefined ? `${base}.` : `${base}, next expires ${inWords(next - nowMs)}.`;
}

export function CredentialsPanel({ view }: { view: CredentialsView }) {
  const [details, setDetails] = useState<string | null>(null);
  const adapter = view.adapters.find((a) => a.kind === details) ?? null;
  const nowMs = Date.now();
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Each change that writes to a target can use a credential minted for that one action and
        revoked when it ends. Names and ids only: a credential's value is never shown. Setup is in
        docs/credentials.md.
      </p>
      <SettingsRows label="Credential adapters">
        {view.adapters.map((a) => (
          <SettingsRow
            key={a.kind}
            name={KIND_LABEL[a.kind] ?? a.kind}
            state={credentialRowState(a.kind, view.recent, nowMs)}
            actions={
              <Button type="button" variant="outline" size="sm" onClick={() => setDetails(a.kind)}>
                Details
              </Button>
            }
          />
        ))}
      </SettingsRows>
      <RowDialog
        open={adapter !== null}
        onClose={() => setDetails(null)}
        title={adapter ? `${KIND_LABEL[adapter.kind] ?? adapter.kind} credentials` : "Credentials"}
        wide
      >
        {adapter ? (
          <>
            <DetailList
              items={[
                ["Adapter", adapter.adapter],
                [
                  "Credentials",
                  adapter.mints ? "Short-lived, per action" : "Long-lived, as configured",
                ],
                [
                  "Root secret from",
                  adapter.rootSource === null
                    ? "Not used"
                    : `${adapter.rootSource}: ${adapter.rootName ?? ""}`,
                ],
              ]}
            />
            <IssuedTable rows={view.recent.filter((r) => r.kind === adapter.kind)} />
          </>
        ) : null}
      </RowDialog>
    </div>
  );
}

function IssuedTable({ rows }: { rows: CredentialRow[] }) {
  return (
    <div>
      <h4 className="text-sm font-medium">Recently issued</h4>
      {rows.length === 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">
          No credential has been issued. With the static adapters none is: changes use the
          configured credentials.
        </p>
      ) : (
        <div className="mt-2 overflow-x-auto">
          <Table aria-label="Recently issued credentials">
            <TableHeader>
              <TableRow>
                <TableHead>Id</TableHead>
                <TableHead>For</TableHead>
                <TableHead>Issued</TableHead>
                <TableHead>Expires</TableHead>
                <TableHead>State</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={`${r.kind}:${r.id}`}>
                  <TableCell>
                    <code>{r.id}</code>
                  </TableCell>
                  <TableCell>
                    {r.planId ? (
                      <Link to={`/plans/${encodeURIComponent(r.planId)}`} className="underline">
                        {r.purpose}
                      </Link>
                    ) : (
                      r.purpose
                    )}
                  </TableCell>
                  <TableCell>{formatTime(r.issuedAt)}</TableCell>
                  <TableCell>{formatTime(r.expiresAt)}</TableCell>
                  <TableCell>
                    {STATE_LABEL[r.state]}
                    {r.revokedAt ? `, ${formatTime(r.revokedAt)}` : ""}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

/** Loads the view and shows it in a Settings card. */
export function CredentialsSection() {
  const [view, setView] = useState<CredentialsView | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const next = await getCredentials();
        if (live) setView(next);
      } catch {
        if (live) setFailed(true);
      }
    })();
    return () => {
      live = false;
    };
  }, []);
  useReportSettingsSection(
    view ? credentialsState(view, Date.now()) : failed ? COULD_NOT_BE_READ : null,
  );
  return (
    <div>
      {view !== null ? (
        <CredentialsPanel view={view} />
      ) : (
        <p className="text-sm text-muted-foreground">
          {failed ? "The credentials could not be loaded." : "Loading..."}
        </p>
      )}
    </div>
  );
}
