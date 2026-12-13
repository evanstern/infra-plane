import type { HouseholdService, HouseholdStatusView } from "@infra-plane/contracts";
import { StateIcon } from "@infra-plane/ui/components/ds/icons";
import { formatTime } from "@infra-plane/ui/lib/format";
import type { CSSProperties } from "react";
import { householdBadge, sinceText } from "~/lib/household";

/** The state as a pill: icon and word together, so it never rests on colour alone. */
export function HouseholdStateBadge({ state }: { state: HouseholdService["state"] }) {
  const spec = householdBadge(state);
  const style = {
    backgroundColor: `var(--${spec.token}-bg)`,
    color: `var(--${spec.token}-fg)`,
  } as CSSProperties;
  return (
    <span
      data-slot="household-state"
      data-state={state}
      style={style}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-base font-semibold whitespace-nowrap"
    >
      <StateIcon icon={spec.icon} className="size-4 shrink-0" />
      {spec.label}
    </span>
  );
}

function Row({ service }: { service: HouseholdService }) {
  const since = sinceText(service.state, service.since, formatTime);
  return (
    <li
      data-slot="household-service"
      data-state={service.state}
      className="flex flex-col gap-1 rounded-lg border p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="text-lg font-semibold">{service.name}</h2>
        <HouseholdStateBadge state={service.state} />
      </div>
      {service.description ? (
        <p className="text-sm text-muted-foreground">{service.description}</p>
      ) : null}
      {service.reason ? (
        <p data-slot="household-reason" className="text-base">
          {service.reason.text}
        </p>
      ) : null}
      {since ? <p className="text-sm text-muted-foreground">{since}</p> : null}
    </li>
  );
}

/** The household status list (spec 133): large plain rows, then when it was last read. */
export function HouseholdStatus({ status }: { status: HouseholdStatusView }) {
  return (
    <section aria-labelledby="household-heading" className="space-y-4">
      <h1 id="household-heading" className="text-2xl font-semibold">
        Is everything working?
      </h1>
      {status.services.length === 0 ? (
        <p className="text-base text-muted-foreground">
          Nothing is listed here yet. Ask whoever runs the lab to add the services you use.
        </p>
      ) : (
        <ul className="space-y-3">
          {status.services.map((s) => (
            <Row key={s.id} service={s} />
          ))}
        </ul>
      )}
      <p className="text-sm text-muted-foreground">Updated {formatTime(status.readAt)}</p>
    </section>
  );
}
