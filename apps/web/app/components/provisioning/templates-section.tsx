// The VM templates of a node (spec 076 C7), with the VMs cloned from each. Lineage is shown only
// where the hypervisor reports it (linked clones); a template whose clones it cannot tell says so
// instead of showing an empty list that would read as "no clones".
import type { HvTemplateView } from "@infra-plane/contracts";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { Link } from "react-router";
import { cloneWords, templatesOn } from "~/lib/provisioning";

const vmPath = (vmid: number): string => `/estate/vms/${vmid}`;

export function TemplatesSection({
  node,
  templates,
  vmName,
}: {
  node: string;
  templates: readonly HvTemplateView[];
  /** The name of a VM by id, from the inventory; null when it is not listed. */
  vmName: (vmid: number) => string | null;
}) {
  const here = templatesOn(templates, node);
  return (
    <Card data-slot="templates-section">
      <CardHeader>
        <CardTitle>
          <h2>Templates on {node}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {here.length === 0 ? (
          <p className="text-sm text-muted-foreground">No VM templates on this node.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>VMID</TableHead>
                <TableHead>Cloned VMs</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {here.map((t) => {
                const words = cloneWords(t, vmName);
                return (
                  <TableRow key={t.vmid}>
                    <TableCell className="font-medium">{t.name}</TableCell>
                    <TableCell className="mono">{t.vmid}</TableCell>
                    <TableCell>
                      {!words.known ? (
                        <span className="text-muted-foreground">
                          unknown (the hypervisor does not report clones of this template)
                        </span>
                      ) : words.names.length === 0 ? (
                        <span className="text-muted-foreground">none</span>
                      ) : (
                        words.names.map((c, i) => (
                          <span key={c.vmid}>
                            {i > 0 ? ", " : ""}
                            {c.name === null ? (
                              <span className="mono">VM {c.vmid}</span>
                            ) : (
                              <Link to={vmPath(c.vmid)} className="underline underline-offset-2">
                                {c.name}
                              </Link>
                            )}
                          </span>
                        ))
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
