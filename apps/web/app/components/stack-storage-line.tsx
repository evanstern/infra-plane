import type { StackDetail } from "@infra-plane/contracts";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { DisclosureLine } from "~/components/disclosure-line";
import { storageLine } from "~/lib/stack-overview";

/**
 * Volumes and networks as one line, e.g. "3 volumes, 2 networks", that opens to the two lists
 * (spec 161). Left out when the host declares neither. A volume nothing mounts says so from the data;
 * no reason is invented where the data gives none.
 */
export function StackStorageLine({ detail }: { detail: StackDetail }) {
  const line = storageLine(detail);
  if (!line) return null;
  const names = new Map(detail.workloads.map((w) => [w.id, w.name]));
  const nameOf = (id: string) => names.get(id) ?? id;
  return (
    <DisclosureLine
      slot="storage-line"
      summary={
        <>
          <span className="font-medium">{line.title}</span>
          <span className="text-xs text-muted-foreground">{line.sub}</span>
        </>
      }
    >
      {detail.volumes ? (
        detail.volumes.length === 0 ? (
          <p className="text-muted-foreground">No volumes.</p>
        ) : (
          <Table aria-label="Volumes">
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Driver</TableHead>
                <TableHead>Mounted by</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {detail.volumes.map((v) => (
                <TableRow key={v.name}>
                  <TableCell className="mono font-medium">{v.name}</TableCell>
                  <TableCell>{v.driver ?? "-"}</TableCell>
                  <TableCell>
                    {v.mounts.length === 0
                      ? "no container mounts it"
                      : v.mounts.map((m) => (
                          <div key={`${m.workloadId}:${m.path}`}>
                            <span className="mono">{nameOf(m.workloadId)}</span> at{" "}
                            <span className="mono">{m.path}</span>
                          </div>
                        ))}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )
      ) : null}
      {detail.networks ? (
        detail.networks.length === 0 ? (
          <p className="text-muted-foreground">No networks.</p>
        ) : (
          <Table aria-label="Networks">
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Driver</TableHead>
                <TableHead>Joined by</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {detail.networks.map((n) => (
                <TableRow key={n.name}>
                  <TableCell className="mono font-medium">{n.name}</TableCell>
                  <TableCell>{n.driver ?? "-"}</TableCell>
                  <TableCell className="mono">
                    {n.workloadIds.length === 0
                      ? "no container joins it"
                      : n.workloadIds.map(nameOf).join(", ")}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )
      ) : null}
    </DisclosureLine>
  );
}
