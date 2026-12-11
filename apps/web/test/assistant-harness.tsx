// A small shell for the assistant tests (spec 033): the provider, the Assistant button, the panel
// and an outlet over the routes the view registry knows. Not a test file itself.
import { act, render } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { AssistantButton } from "../app/components/assistant/assistant-button";
import { AssistantPanel } from "../app/components/assistant/assistant-panel";
import {
  type AssistantApi,
  AssistantProvider,
  useAssistant,
} from "../app/components/assistant/assistant-provider";
import { estateView, nodeView, plansView, vmTabView, vmView } from "../app/lib/views";

export const harness: { api: AssistantApi } = { api: undefined as unknown as AssistantApi };

function Probe() {
  harness.api = useAssistant();
  return null;
}

/** Pretends the window is `width` px wide for the width media queries. */
export function stubWidth(width: number): void {
  window.matchMedia = ((query: string) => {
    const max = /max-width:\s*([\d.]+)px/.exec(query);
    const matches = max ? width <= Number(max[1]) : false;
    return {
      matches,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      onchange: null,
      dispatchEvent: () => false,
    } as unknown as MediaQueryList;
  }) as typeof window.matchMedia;
}

function Frame({ mode }: { mode: "docked" | "overlay" }) {
  return (
    <AssistantProvider initialMode={mode}>
      <Probe />
      <header>
        <AssistantButton />
      </header>
      <main>
        <Outlet />
      </main>
      <AssistantPanel />
    </AssistantProvider>
  );
}

export function setup(path: string, mode: "docked" | "overlay" = "docked") {
  const router = createMemoryRouter(
    [
      {
        path: "/",
        element: <Frame mode={mode} />,
        children: [
          { path: "estate", handle: { view: estateView }, element: <p>Estate page</p> },
          { path: "plans", handle: { view: plansView }, element: <p>Plans page</p> },
          { path: "ask", element: <p>Ask page</p> },
          { path: "ask/:id", element: <p>Ask page</p> },
          {
            path: "estate/vms/:vmid",
            handle: { view: vmView },
            loader: ({ params }) => ({ vm: { vmid: Number(params.vmid), name: "demo-web" } }),
            element: <Outlet />,
            children: [
              { index: true, element: <p>VM page</p> },
              { path: "backups", handle: { view: vmTabView("backups") }, element: <p>Backups</p> },
            ],
          },
          {
            path: "estate/nodes/:node",
            handle: { view: nodeView },
            loader: ({ params }) => ({ node: { name: params.node } }),
            element: <p>Node page</p>,
          },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  const utils = render(<RouterProvider router={router} />);
  return { router, ...utils };
}

export async function go(router: ReturnType<typeof setup>["router"], to: string): Promise<void> {
  await act(async () => {
    await router.navigate(to);
  });
}
