import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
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
import { Link } from "react-router";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import { getDevices, isSignedOut, loadSignedIn } from "~/lib/api";
import { deviceAddress, deviceLabel, sourcesText } from "~/lib/discovery";
import { devicesView } from "~/lib/views";
import type { Route } from "./+types/estate.devices";

export const handle = { view: devicesView };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Discovered devices - infra-plane" }];
}

export async function clientLoader() {
  return loadSignedIn(() => getDevices());
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Discovered devices</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function DevicesPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  const { configured, devices } = loaderData;
  return (
    <section className="space-y-6">
      <div className="flex items-center gap-2">
        <TreeButton />
        <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
          Estate / Devices
        </nav>
      </div>
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Discovered devices</h1>
        <p className="text-sm text-muted-foreground">
          Devices on the network that no VM, container, host or source-of-truth entry accounts for,
          and those you adopted or ignored.
        </p>
      </div>
      {!configured ? (
        <Card data-slot="devices-off">
          <CardHeader>
            <CardTitle>
              <h2>Network discovery is not configured</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            Set IP_DISCOVERY_FILE to turn it on; docs/discovery.md says how.
          </CardContent>
        </Card>
      ) : devices.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nothing unaccounted for has been seen on the network.
        </p>
      ) : (
        <Table aria-label="Discovered devices">
          <TableHeader>
            <TableRow>
              <TableHead>Device</TableHead>
              <TableHead>State</TableHead>
              <TableHead>Address</TableHead>
              <TableHead>Seen by</TableHead>
              <TableHead>Last seen</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {devices.map((d) => (
              <TableRow key={d.key}>
                <TableCell>
                  <Link to={deviceAddress(d.key)} className="underline underline-offset-2">
                    {deviceLabel(d)}
                  </Link>
                </TableCell>
                <TableCell>
                  <StatusBadge family="Device" state={d.state} />
                </TableCell>
                <TableCell className="mono">{d.ip ?? d.mac ?? ""}</TableCell>
                <TableCell>{sourcesText(d.sources)}</TableCell>
                <TableCell>{formatTime(d.lastSeen)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
