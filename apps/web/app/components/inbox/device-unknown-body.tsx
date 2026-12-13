// The evidence body of device.unknown (spec 129): what discovery knows about the device, with Adopt
// and Ignore. The item id carries the device key (`device.unknown:<key>`). Facts only; no secret.
import { useEffect, useState } from "react";
import { DeviceActions } from "~/components/discovery/device-actions";
import { DeviceFacts } from "~/components/discovery/device-facts";
import { type DeviceView, getDevice, type InboxItem } from "~/lib/api";

export function DeviceUnknownBody({ item }: { item: InboxItem }) {
  const key = item.id.slice(item.kind.length + 1);
  const [device, setDevice] = useState<DeviceView | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    getDevice(key).then(
      (d) => {
        if (!cancelled) setDevice(d);
      },
      () => {
        if (!cancelled) setDevice(null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [key]);
  if (device === undefined) return <p className="text-sm text-muted-foreground">Loading...</p>;
  if (device === null) {
    return <p className="text-sm text-muted-foreground">The device could not be read just now.</p>;
  }
  return (
    <section data-slot="device-unknown-body" className="space-y-3">
      <DeviceFacts device={device} />
      <DeviceActions device={device} />
    </section>
  );
}
