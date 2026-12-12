// Settings → Credentials (spec 115 D6, ADR-0101): which credential-broker adapter serves each
// target kind, where its root secret comes from (a name, never a value), and the ids of the last
// credentials issued and revoked. A credential's value is never read or shown here. Operators only,
// as every Settings page is while the owner role is not in this version.
import type { CredentialRow, CredentialsView } from "@infra-plane/contracts";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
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

const KIND_LABEL: Record<string, string> = { proxmox: "Proxmox", github: "GitHub" };

const STATE_LABEL: Record<CredentialRow["state"], string> = {
  issued: "In use",
  revoked: "Revoked",
  revoke_failed: "Revoke failed, retrying",
  expired: "Expired",
};

export function CredentialsPanel({ view }: { view: CredentialsView }) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Each change that writes to a target can use a credential minted for that one action and
        revoked when it ends. Names and ids only: a credential's value is never shown. Setup is in
        docs/credentials.md.
      </p>
      <div className="overflow-x-auto">
        <Table aria-label="Credential adapters">
          <TableHeader>
            <TableRow>
              <TableHead>Target</TableHead>
              <TableHead>Adapter</TableHead>
              <TableHead>Credentials</TableHead>
              <TableHead>Root secret from</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {view.adapters.map((a) => (
              <TableRow key={a.kind}>
                <TableCell>{KIND_LABEL[a.kind] ?? a.kind}</TableCell>
                <TableCell>{a.adapter}</TableCell>
                <TableCell>
                  {a.mints ? "Short-lived, per action" : "Long-lived, as configured"}
                </TableCell>
                <TableCell>
                  {a.rootSource === null ? "Not used" : `${a.rootSource}: ${a.rootName ?? ""}`}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div>
        <h3 className="text-sm font-medium">Recently issued</h3>
        {view.recent.length === 0 ? (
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
                  <TableHead>Target</TableHead>
                  <TableHead>For</TableHead>
                  <TableHead>Issued</TableHead>
                  <TableHead>Expires</TableHead>
                  <TableHead>State</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {view.recent.map((r) => (
                  <TableRow key={`${r.kind}:${r.id}`}>
                    <TableCell>
                      <code>{r.id}</code>
                    </TableCell>
                    <TableCell>{KIND_LABEL[r.kind] ?? r.kind}</TableCell>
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
  return (
    <Card id="credentials">
      <CardHeader>
        <CardTitle>
          <h2>Credentials</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {view !== null ? (
          <CredentialsPanel view={view} />
        ) : (
          <p className="text-sm text-muted-foreground">
            {failed ? "The credentials could not be loaded." : "Loading..."}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
