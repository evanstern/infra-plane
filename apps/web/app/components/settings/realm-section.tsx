// Settings → Realm (spec 125 D5, ADR-0115): the effective configuration and where each part came
// from (environment, the manifest, or a default). Read only: editing stays in the manifest, the
// environment and the app overlays. A secret shows its name and set or missing, never a value.
import type { RealmView } from "@infra-plane/contracts";
import { Badge } from "@infra-plane/ui/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { useEffect, useState } from "react";
import { getRealm } from "~/lib/api";

const SOURCE_LABEL = { env: "Environment", realm: "Manifest", default: "Default" } as const;

export function RealmPanel({ view }: { view: RealmView }) {
  const listed = view.variables.filter((v) => v.secret || v.source !== "default");
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground" data-slot="realm-manifest">
        {view.manifest === null ? (
          "No manifest: this deployment is configured by variables and files."
        ) : (
          <>
            Manifest: <code>{view.manifest}</code>. The environment wins over the manifest. To
            change a value, edit the manifest or the environment and restart; docs/adopting.md.
          </>
        )}
      </p>
      <div className="overflow-x-auto">
        <Table aria-label="Configuration sections">
          <TableHeader>
            <TableRow>
              <TableHead>Section</TableHead>
              <TableHead>Source</TableHead>
              <TableHead>Replaces</TableHead>
              <TableHead>Format</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {view.sections.map((s) => (
              <TableRow key={s.section}>
                <TableCell>
                  <code>{s.section}</code>
                  <div className="text-xs text-muted-foreground">{s.description}</div>
                </TableCell>
                <TableCell>{SOURCE_LABEL[s.source]}</TableCell>
                <TableCell>
                  <code>{s.variable}</code>
                </TableCell>
                <TableCell>{s.doc}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="overflow-x-auto">
        <Table aria-label="Configuration variables">
          <TableHeader>
            <TableRow>
              <TableHead>Variable</TableHead>
              <TableHead>Source</TableHead>
              <TableHead>Value</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {listed.map((v) => (
              <TableRow key={v.name}>
                <TableCell>
                  <code>{v.name}</code>
                </TableCell>
                <TableCell>{v.secret ? "Secret" : SOURCE_LABEL[v.source]}</TableCell>
                <TableCell>
                  {v.secret ? (
                    <Badge variant={v.state === "set" ? "secondary" : "outline"}>
                      {v.state === "set" ? "set" : "missing"}
                    </Badge>
                  ) : (
                    <code>{v.value ?? ""}</code>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

/** Loads the view and shows it in a Settings card. */
export function RealmSection() {
  const [view, setView] = useState<RealmView | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const next = await getRealm();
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
    <Card id="realm">
      <CardHeader>
        <CardTitle>
          <h2>Realm</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {view !== null ? (
          <RealmPanel view={view} />
        ) : (
          <p className="text-sm text-muted-foreground">
            {failed ? "The configuration view could not be loaded." : "Loading..."}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
