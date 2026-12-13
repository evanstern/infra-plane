import type { DeviceView } from "@infra-plane/contracts";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { useOutletContext } from "react-router";
import { DeviceActions } from "~/components/discovery/device-actions";
import { DeviceFacts } from "~/components/discovery/device-facts";

// The device's Overview tab: what discovery knows about it and, while unadopted, Adopt and Ignore.
export function meta() {
  return [{ title: "Device overview - infra-plane" }];
}

export default function DeviceOverviewRoute() {
  const { device } = useOutletContext<{ device: DeviceView }>();
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>What discovery knows</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <DeviceFacts device={device} />
          <DeviceActions device={device} />
        </CardContent>
      </Card>
    </div>
  );
}
