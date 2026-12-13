// Adopt and Ignore for a device discovery found (spec 129). Each makes a plan through the plan API
// (`device.adopt`, `device.ignore`) and opens it; nothing is written until an operator approves it.
import type { DeviceView } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Input } from "@infra-plane/ui/components/ui/input";
import { type FormEvent, useId, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import { createDeviceAdoptPlan, createDeviceIgnorePlan, planPath } from "~/lib/api";
import { slugOf } from "~/lib/discovery";

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : "Unexpected error");

export function DeviceActions({ device }: { device: DeviceView }) {
  const csrf = useCsrf();
  const uid = useId();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [open, setOpen] = useState<"adopt" | "ignore" | null>(
    params.get("adopt") ? "adopt" : params.get("ignore") ? "ignore" : null,
  );
  const [name, setName] = useState(slugOf(device.hostname));
  const [purpose, setPurpose] = useState("");
  const [placement, setPlacement] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (device.state !== "unknown") return null;

  async function go(make: () => Promise<{ id: string }>) {
    setBusy(true);
    setError(null);
    try {
      const plan = await make();
      await navigate(planPath(plan.id));
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  }

  const adopt = (event: FormEvent) => {
    event.preventDefault();
    void go(() =>
      createDeviceAdoptPlan(
        {
          key: device.key,
          name: name.trim(),
          purpose: purpose.trim(),
          ...(placement.trim() ? { placementHost: placement.trim() } : {}),
        },
        csrf,
      ),
    );
  };
  const ignore = (event: FormEvent) => {
    event.preventDefault();
    void go(() =>
      createDeviceIgnorePlan(
        { key: device.key, ...(reason.trim() ? { reason: reason.trim() } : {}) },
        csrf,
      ),
    );
  };

  return (
    <div data-slot="device-actions" className="space-y-3">
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          variant={open === "adopt" ? "default" : "outline"}
          aria-expanded={open === "adopt"}
          onClick={() => setOpen(open === "adopt" ? null : "adopt")}
        >
          Adopt
        </Button>
        <Button
          type="button"
          size="sm"
          variant={open === "ignore" ? "default" : "outline"}
          aria-expanded={open === "ignore"}
          onClick={() => setOpen(open === "ignore" ? null : "ignore")}
        >
          Ignore
        </Button>
      </div>
      {open === "adopt" ? (
        <form aria-label="Adopt device" onSubmit={adopt} className="space-y-2">
          <p className="text-sm text-muted-foreground">
            Writes a catalog entry for this device. An operator approves the plan first.
          </p>
          <label htmlFor={`${uid}-name`} className="block text-sm">
            Catalog name
            <Input
              id={`${uid}-name`}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              pattern="[a-z0-9][a-z0-9-]{0,62}"
              title="Lowercase letters, digits and dashes"
            />
          </label>
          <label htmlFor={`${uid}-purpose`} className="block text-sm">
            What it is for
            <Input
              id={`${uid}-purpose`}
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              required
            />
          </label>
          <label htmlFor={`${uid}-placement`} className="block text-sm">
            Host (optional, default the catalog name)
            <Input
              id={`${uid}-placement`}
              value={placement}
              onChange={(e) => setPlacement(e.target.value)}
            />
          </label>
          <Button
            type="submit"
            size="sm"
            disabled={busy || name.trim() === "" || purpose.trim() === ""}
          >
            {busy ? "Planning..." : "Plan the adoption"}
          </Button>
        </form>
      ) : null}
      {open === "ignore" ? (
        <form aria-label="Ignore device" onSubmit={ignore} className="space-y-2">
          <p className="text-sm text-muted-foreground">
            Hides this device until its MAC or, once scanned, its open ports change.
          </p>
          <label htmlFor={`${uid}-reason`} className="block text-sm">
            Reason (optional)
            <Input
              id={`${uid}-reason`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? "Planning..." : "Plan the ignore"}
          </Button>
        </form>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
