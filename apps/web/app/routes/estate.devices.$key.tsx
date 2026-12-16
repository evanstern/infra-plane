import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Link, Outlet } from "react-router";
import { NeedsYou } from "~/components/needs-you";
import { EntityFrame } from "~/components/shell/entity-frame";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import { getDevice, isSignedOut, loadSignedIn } from "~/lib/api";
import { DEVICES_ADDRESS, deviceAddress, deviceLabel } from "~/lib/discovery";
import { deviceBrief } from "~/lib/entity-brief";
import { loadNeedsYou } from "~/lib/needs-you";
import { deviceView } from "~/lib/views";
import type { Route } from "./+types/estate.devices.$key";

export const handle = { view: deviceView };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Device ${params.key} - infra-plane` }];
}

// The device's frame: its header. One tab, the Overview.
export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(async () => {
    const [device, needsYou] = await Promise.all([
      getDevice(params.key),
      // The entity's open Inbox items for "Needs you"; a failed read shows none (spec 142).
      loadNeedsYou(`device:${params.key}`),
    ]);
    return { device, key: params.key, needsYou };
  });
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Device</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function DeviceLayout({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  const { device, key, needsYou = [] } = loaderData;
  if (!device) {
    return (
      <section className="space-y-4">
        <TreeButton />
        <h1 className="text-2xl font-semibold">Device not found</h1>
        <p className="text-sm text-muted-foreground">
          Discovery has no device {key}. It may have been forgotten after it stopped answering.
        </p>
        <Link to="/estate" className="text-sm underline">
          Back to the estate
        </Link>
      </section>
    );
  }
  const label = deviceLabel(device);
  const brief = deviceBrief(device);
  return (
    <div className="space-y-6">
      <EntityFrame
        kind="device"
        base={deviceAddress(device.key)}
        shown={["overview"]}
        breadcrumb={[
          { label: "Estate", to: "/estate" },
          { label: "Devices", to: DEVICES_ADDRESS },
          { label, to: deviceAddress(device.key) },
        ]}
        name={label}
        flags={
          device.state === "unknown" ? { overview: { family: "Device", state: "unknown" } } : {}
        }
        pills={<StatusBadge family="Device" state={device.state} />}
        sentence={brief.sentence}
        facts={brief.facts}
        details={brief.details}
        needsYou={<NeedsYou items={needsYou} />}
      />
      <Outlet context={{ device }} />
    </div>
  );
}
