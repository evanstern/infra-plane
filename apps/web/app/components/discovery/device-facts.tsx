// The facts of one discovered device (spec 129): identity, where it was seen, when, and what an
// adoption or an ignore recorded. Shown on the device page and under the Inbox item.
import type { DeviceView } from "@infra-plane/contracts";
import { formatTime } from "@infra-plane/ui/lib/format";
import { Link } from "react-router";
import { sourcesText } from "~/lib/discovery";

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex flex-wrap gap-2">
    <dt className="w-32 text-muted-foreground">{label}</dt>
    <dd className="m-0 min-w-0 break-words">{children}</dd>
  </div>
);

export function DeviceFacts({ device }: { device: DeviceView }) {
  return (
    <dl data-slot="device-facts" className="m-0 space-y-1 text-sm">
      <Row label="MAC address">
        {device.mac ? <span className="mono">{device.mac}</span> : "not seen"}
      </Row>
      <Row label="IP address">
        {device.ip ? <span className="mono">{device.ip}</span> : "not seen"}
      </Row>
      <Row label="Hostname">{device.hostname ?? "none reported"}</Row>
      <Row label="Vendor">{device.vendor ?? "unknown"}</Row>
      <Row label="Open ports">
        {device.ports === null ? (
          "not scanned"
        ) : device.ports.length === 0 ? (
          "none seen"
        ) : (
          <span className="mono">{device.ports.join(", ")}</span>
        )}
      </Row>
      <Row label="Seen by">{sourcesText(device.sources)}</Row>
      <Row label="First seen">{formatTime(device.firstSeen)}</Row>
      <Row label="Last seen">{formatTime(device.lastSeen)}</Row>
      {device.returnedBecause ? <Row label="Returned because">{device.returnedBecause}</Row> : null}
      {device.state === "ignored" ? (
        <Row label="Ignored">
          {device.ignoredReason ?? "no reason given"}
          {device.ignoredAt ? ` (${formatTime(device.ignoredAt)})` : ""}
        </Row>
      ) : null}
      {device.state === "adopted" ? (
        <Row label="Catalog entry">
          {device.catalogName ? (
            <Link
              to={`/estate/services/${encodeURIComponent(device.catalogName)}`}
              className="underline"
            >
              {device.catalogName}
            </Link>
          ) : (
            "none"
          )}
          {device.adoptedAt ? ` (adopted ${formatTime(device.adoptedAt)})` : ""}
        </Row>
      ) : null}
    </dl>
  );
}
