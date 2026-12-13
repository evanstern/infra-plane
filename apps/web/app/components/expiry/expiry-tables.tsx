// The item and tunnel tables of the Expiry report and of the Health tab section (spec 065 D10).
import type { ExpiryItemView, ExpiryTunnelView } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { formatAgo } from "@infra-plane/ui/lib/format";
import { Link } from "react-router";
import { RenewButton } from "~/components/expiry/renew-links";
import { daysLeftText, KIND_LABEL } from "~/lib/expiry";
import { entityHref, entityLabel } from "~/lib/health";

function EntityCell({ entity }: { entity: string | null }) {
  if (entity === null) return <>-</>;
  const href = entityHref(entity);
  return href ? (
    <Link to={href} className="underline-offset-2 hover:underline">
      {entityLabel(entity)}
    </Link>
  ) : (
    <>{entityLabel(entity)}</>
  );
}

const stale = (read: { stale: boolean; readAt: string }, nowMs: number) =>
  read.stale ? { confirmedAt: read.readAt, nowMs } : undefined;

export function ItemsTable({
  items,
  nowMs,
  showEntity = true,
}: {
  items: readonly ExpiryItemView[];
  nowMs: number;
  /** The Health tab is already on the entity, so it leaves the column out. */
  showEntity?: boolean;
}) {
  const canRenew = items.some((i) => i.renewable === true);
  return (
    <div className="relative overflow-x-auto">
      <Table aria-label="Expiry items">
        <TableHeader>
          <TableRow>
            <TableHead>Kind</TableHead>
            <TableHead>Subject</TableHead>
            {showEntity ? <TableHead>Entity</TableHead> : null}
            <TableHead>Source</TableHead>
            <TableHead>Days left</TableHead>
            <TableHead>State</TableHead>
            <TableHead>Last read</TableHead>
            {canRenew ? <TableHead>Renew</TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((i) => (
            <TableRow key={i.id} data-item={i.id}>
              <TableCell>{KIND_LABEL[i.kind]}</TableCell>
              <TableCell className="mono font-medium" title={i.detail}>
                {i.subject}
              </TableCell>
              {showEntity ? (
                <TableCell>
                  <EntityCell entity={i.entity} />
                </TableCell>
              ) : null}
              <TableCell>{i.source}</TableCell>
              <TableCell className="tabular-nums">{daysLeftText(i)}</TableCell>
              <TableCell>
                <StatusBadge family="Expiry" state={i.state} stale={stale(i, nowMs)} />
              </TableCell>
              <TableCell className="tabular-nums">{formatAgo(i.readAt, nowMs)}</TableCell>
              {canRenew ? (
                <TableCell>
                  {i.renewable === true && i.kind === "certificate" ? (
                    <RenewButton itemId={i.id} subject={i.subject} />
                  ) : null}
                </TableCell>
              ) : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function TunnelsTable({
  tunnels,
  nowMs,
  showEntity = true,
}: {
  tunnels: readonly ExpiryTunnelView[];
  nowMs: number;
  showEntity?: boolean;
}) {
  return (
    <div className="relative overflow-x-auto">
      <Table aria-label="Tunnels">
        <TableHeader>
          <TableRow>
            <TableHead>Tunnel</TableHead>
            {showEntity ? <TableHead>Entity</TableHead> : null}
            <TableHead>Source</TableHead>
            <TableHead>State</TableHead>
            <TableHead>Last seen</TableHead>
            <TableHead>Last read</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {tunnels.map((t) => (
            <TableRow key={t.id} data-tunnel={t.id}>
              <TableCell className="mono font-medium">{t.subject}</TableCell>
              {showEntity ? (
                <TableCell>
                  <EntityCell entity={t.entity} />
                </TableCell>
              ) : null}
              <TableCell>{t.source}</TableCell>
              <TableCell>
                <StatusBadge family="Check" state={t.state} stale={stale(t, nowMs)} />
              </TableCell>
              <TableCell className="tabular-nums">
                {t.lastSeen ? formatAgo(t.lastSeen, nowMs) : "never"}
              </TableCell>
              <TableCell className="tabular-nums">{formatAgo(t.readAt, nowMs)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
