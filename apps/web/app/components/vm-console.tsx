import { Button } from "@infra-plane/ui/components/ui/button";
import { Dialog, DialogContent } from "@infra-plane/ui/components/ui/dialog";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";

interface VmLike {
  vmid: number;
  name: string;
  status: string;
}

/**
 * The Console action in a VM's header (spec 062). One click opens a confirmation that names the VM;
 * a stopped VM gets the button disabled, with the reason beside it. Absent without the capability.
 */
export function ConsoleAction({ vm, canConsole }: { vm: VmLike; canConsole: boolean }) {
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  if (!canConsole) return null;
  const stopped = vm.status !== "running";
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={stopped}
        aria-label={`Console of ${vm.name}`}
        aria-describedby={stopped ? `console-why-${vm.vmid}` : undefined}
        onClick={() => setConfirming(true)}
      >
        Console
      </Button>
      {stopped ? (
        <span id={`console-why-${vm.vmid}`} className="text-xs text-muted-foreground">
          VM is stopped
        </span>
      ) : null}
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent
          title="Open a console"
          description={`Open a console on ${vm.name}`}
          className="top-[20vh] max-w-md"
        >
          <div className="grid gap-4 p-4">
            <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">
              Open a console on {vm.name}?
            </h2>
            <p className="text-sm">
              You get the keyboard, mouse and screen of the VM, as if at its console. Opening and
              closing are written to the audit log; the screen is never recorded. It closes after 15
              minutes without use.
            </p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                onClick={() => {
                  setConfirming(false);
                  void navigate(`/estate/vms/${vm.vmid}/console`);
                }}
              >
                Open console on {vm.name}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

type ConsoleState = "connecting" | "connected" | "failed" | "closed";

/** The console websocket's address on this origin; the server pipes it to the hypervisor. */
export const consoleUrl = (vmid: number, loc: Pick<Location, "protocol" | "host"> = location) =>
  `${loc.protocol === "https:" ? "wss" : "ws"}://${loc.host}/api/console/${vmid}`;

/**
 * The full-size console view. noVNC is loaded in the browser only (it needs `window`), connects
 * to the server's websocket with no password (the server answers the hypervisor's authentication
 * itself), and scales the screen to fit. A close before the first frame reads "Could not open a
 * console"; the reason is never more than that, and no address or credential is in the page.
 */
export function VmConsole({ vm }: { vm: VmLike }) {
  const screen = useRef<HTMLElement>(null);
  const [state, setState] = useState<ConsoleState>("connecting");
  const [disconnect, setDisconnect] = useState<(() => void) | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    let cancelled = false;
    let rfb: import("@novnc/novnc").default | null = null;
    const target = screen.current;
    if (!target) return;
    let connected = false;
    void import("@novnc/novnc")
      .then(({ default: RFB }) => {
        if (cancelled) return;
        rfb = new RFB(target, consoleUrl(vm.vmid), { wsProtocols: ["binary"] });
        rfb.scaleViewport = true;
        rfb.resizeSession = false;
        rfb.addEventListener("connect", () => {
          connected = true;
          setState("connected");
          rfb?.focus();
        });
        // The server needs no credentials from the browser; a prompt means something is wrong.
        rfb.addEventListener("credentialsrequired", () => rfb?.disconnect());
        rfb.addEventListener("disconnect", () => {
          if (!cancelled) setState(connected ? "closed" : "failed");
        });
        const r = rfb;
        setDisconnect(() => () => r.disconnect());
      })
      .catch(() => {
        if (!cancelled) setState("failed");
      });
    return () => {
      cancelled = true;
      rfb?.disconnect();
    };
  }, [vm.vmid]);

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Console of {vm.name}</h2>
        <div className="flex items-center gap-2">
          <span role="status" className="text-sm text-muted-foreground">
            {state === "connecting" ? "Connecting..." : null}
            {state === "connected" ? "Connected" : null}
            {state === "closed" ? "Console closed" : null}
          </span>
          {state === "connecting" || state === "connected" ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                disconnect?.();
                void navigate(`/estate/vms/${vm.vmid}`);
              }}
            >
              Close console
            </Button>
          ) : null}
        </div>
      </div>
      {state === "failed" ? (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          Could not open a console. The VM may have stopped, or a console of yours is already open
          on it.{" "}
          <Link to={`/estate/vms/${vm.vmid}`} className="underline">
            Back to the VM
          </Link>
        </p>
      ) : null}
      {state === "closed" ? (
        <p className="text-sm text-muted-foreground">
          The console closed.{" "}
          <Link to={`/estate/vms/${vm.vmid}/console`} reloadDocument className="underline">
            Open it again
          </Link>
        </p>
      ) : null}
      <section
        ref={screen}
        data-testid="console-screen"
        aria-label={`Screen of ${vm.name}`}
        className="h-[calc(100vh-18rem)] min-h-[20rem] w-full overflow-hidden rounded-md border bg-muted"
      />
    </section>
  );
}
