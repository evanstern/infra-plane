// Spec 062 T014: the Console header action (confirm naming the VM; absent without the capability;
// disabled on a stopped VM) and the full-size console view (noVNC client-side, no password prompt,
// scaled to fit, "Could not open a console" on failure, nothing but the page's own address).
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConsoleAction, consoleUrl, VmConsole } from "../app/components/vm-console";

type Listener = (event: Event) => void;
const instances: FakeRfb[] = [];
class FakeRfb {
  scaleViewport = false;
  resizeSession = true;
  disconnected = 0;
  private listeners = new Map<string, Listener[]>();
  constructor(
    readonly target: HTMLElement,
    readonly url: string,
    readonly options: unknown,
  ) {
    instances.push(this);
  }
  addEventListener(type: string, fn: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  emit(type: string) {
    for (const fn of this.listeners.get(type) ?? []) fn(new Event(type));
  }
  disconnect() {
    this.disconnected += 1;
  }
  focus() {}
}
vi.mock("@novnc/novnc", () => ({ default: FakeRfb }));

beforeEach(() => {
  instances.length = 0;
});
afterEach(cleanup);

const running = { vmid: 9003, name: "demo-ci", status: "running" };
const stopped = { ...running, status: "stopped" };

function renderAt(element: React.ReactNode) {
  const router = createMemoryRouter(
    [
      { path: "/x", element },
      { path: "/estate/vms/:vmid/console", element: <p>console page</p> },
      { path: "/estate/vms/:vmid", element: <p>vm page</p> },
    ],
    { initialEntries: ["/x"] },
  );
  return render(<RouterProvider router={router} />);
}

describe("Console action", () => {
  it("is absent without the capability", () => {
    renderAt(<ConsoleAction vm={running} canConsole={false} />);
    expect(screen.queryByRole("button", { name: /Console/ })).toBeNull();
  });

  it("is disabled on a stopped VM and says why", () => {
    renderAt(<ConsoleAction vm={stopped} canConsole />);
    const button = screen.getByRole("button", { name: "Console of demo-ci" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText("VM is stopped")).toBeTruthy();
  });

  it("asks once, naming the VM, then opens the console view", async () => {
    renderAt(<ConsoleAction vm={running} canConsole />);
    await userEvent.click(screen.getByRole("button", { name: "Console of demo-ci" }));
    expect(await screen.findByText("Open a console on demo-ci?")).toBeTruthy();
    expect(screen.getByText(/audit log/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Open console on demo-ci" }));
    expect(await screen.findByText("console page")).toBeTruthy();
  });

  it("opens nothing when the confirmation is cancelled", async () => {
    renderAt(<ConsoleAction vm={running} canConsole />);
    await userEvent.click(screen.getByRole("button", { name: "Console of demo-ci" }));
    await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(screen.queryByText("console page")).toBeNull();
  });
});

describe("console address", () => {
  it("is the page's own origin with no credential in it", () => {
    expect(consoleUrl(9003, { protocol: "https:", host: "ip.example.internal" })).toBe(
      "wss://ip.example.internal/api/console/9003",
    );
    expect(consoleUrl(9003, { protocol: "http:", host: "localhost:8080" })).toBe(
      "ws://localhost:8080/api/console/9003",
    );
  });
});

describe("Console view", () => {
  it("connects with no credentials, scaled to fit, and reports connected", async () => {
    renderAt(<VmConsole vm={running} />);
    await waitFor(() => expect(instances).toHaveLength(1));
    const rfb = instances[0] as FakeRfb;
    expect(rfb.url).toMatch(/^ws:\/\/[^/]+\/api\/console\/9003$/);
    expect(rfb.options).toEqual({ wsProtocols: ["binary"] });
    expect(rfb.scaleViewport).toBe(true);
    expect(rfb.resizeSession).toBe(false);
    expect(screen.getByRole("status").textContent).toBe("Connecting...");
    rfb.emit("connect");
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Connected"));
  });

  it("never prompts for a password: a credentials request ends the session", async () => {
    renderAt(<VmConsole vm={running} />);
    await waitFor(() => expect(instances).toHaveLength(1));
    const rfb = instances[0] as FakeRfb;
    rfb.emit("credentialsrequired");
    expect(rfb.disconnected).toBe(1);
    expect(screen.queryByLabelText(/password/i)).toBeNull();
  });

  it("says it could not open a console when the socket closes before the first frame", async () => {
    renderAt(<VmConsole vm={running} />);
    await waitFor(() => expect(instances).toHaveLength(1));
    (instances[0] as FakeRfb).emit("disconnect");
    expect(await screen.findByText(/Could not open a console/)).toBeTruthy();
  });

  it("says the console closed after it had connected", async () => {
    renderAt(<VmConsole vm={running} />);
    await waitFor(() => expect(instances).toHaveLength(1));
    const rfb = instances[0] as FakeRfb;
    rfb.emit("connect");
    rfb.emit("disconnect");
    expect(await screen.findByText(/The console closed/)).toBeTruthy();
    expect(screen.queryByText(/Could not open a console/)).toBeNull();
  });

  it("closes the session and leaves for the VM page on Close console", async () => {
    renderAt(<VmConsole vm={running} />);
    await waitFor(() => expect(instances).toHaveLength(1));
    const rfb = instances[0] as FakeRfb;
    await userEvent.click(screen.getByRole("button", { name: "Close console" }));
    expect(rfb.disconnected).toBeGreaterThan(0);
    expect(await screen.findByText("vm page")).toBeTruthy();
  });

  it("disconnects when the page goes away", async () => {
    const { unmount } = renderAt(<VmConsole vm={running} />);
    await waitFor(() => expect(instances).toHaveLength(1));
    unmount();
    expect((instances[0] as FakeRfb).disconnected).toBeGreaterThan(0);
  });
});
