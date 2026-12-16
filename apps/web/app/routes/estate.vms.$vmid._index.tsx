import { ChevronRight } from "lucide-react";
import { Link, useOutletContext } from "react-router";
import { RunRequest } from "~/components/command-bar/run-request";
import { Pill } from "~/components/pill";
import { CapacityChart } from "~/components/storage/capacity-chart";
import { stackAddress } from "~/lib/runtime";
import type { VmLayoutData } from "~/lib/vm-layout";
import { diskLine, stackMark, stackRowWords } from "~/lib/vm-overview";

// The VM's Overview tab (spec 160): what runs here, one line a stack, and the disk in one line that
// opens to its chart. The state itself is the head's brief, so there is no State card.
export function meta() {
  return [{ title: "VM overview - infra-plane" }];
}

export default function VmOverview() {
  const { vm, stacks, stale, canBackUp, diskForecast } = useOutletContext<VmLayoutData>();
  const disk = diskLine(vm, diskForecast);
  return (
    <div className="space-y-6">
      <RunRequest
        entity={{
          kind: "vm",
          name: vm.name,
          to: `/estate/vms/${vm.vmid}`,
          vm: { vmid: vm.vmid, status: vm.status, lock: vm.lock, stale, canBackUp },
        }}
        ids={["start", "shutdown", "reboot", "backup"]}
      />
      <section aria-labelledby="vm-runs-here" className="space-y-2">
        <h2 id="vm-runs-here" className="text-base font-semibold">
          What runs here
        </h2>
        {stacks.length > 0 ? (
          <ul className="divide-y divide-border rounded-md border border-border">
            {stacks.map((stack) => {
              const mark = stackMark(stack);
              const flag =
                stack.flag &&
                !(stack.flag.family === mark.family && stack.flag.state === mark.state)
                  ? stack.flag
                  : null;
              return (
                <li key={`${stack.host}/${stack.name}`}>
                  <Link
                    to={stackAddress(stack.host, stack.name)}
                    data-slot="stack-row"
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm hover:bg-accent"
                  >
                    <Pill spec={mark} />
                    <span className="mono font-medium">{stack.name}</span>
                    <span className="text-muted-foreground">{stackRowWords(stack)}</span>
                    {flag ? (
                      <span className="ml-auto">
                        <Pill spec={flag} />
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nothing is known to run on this VM.</p>
        )}
      </section>
      {disk ? (
        <section aria-labelledby="vm-disk" className="space-y-2">
          <h2 id="vm-disk" className="text-base font-semibold">
            Disk
          </h2>
          {disk.chart && diskForecast ? (
            <details data-slot="disk-line" className="group rounded-md border border-border">
              <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                <span>
                  {disk.text}
                  {disk.growth ? (
                    <span className="text-muted-foreground"> · {disk.growth}</span>
                  ) : null}
                </span>
                <span className="ml-auto text-muted-foreground">Show the chart</span>
                <ChevronRight
                  aria-hidden="true"
                  className="size-4 text-muted-foreground transition-transform group-open:rotate-90"
                />
              </summary>
              <div className="border-t border-border p-3">
                <CapacityChart forecast={diskForecast} />
              </div>
            </details>
          ) : (
            <p data-slot="disk-line" className="text-sm">
              {disk.text}
            </p>
          )}
        </section>
      ) : null}
    </div>
  );
}
