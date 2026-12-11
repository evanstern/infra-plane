// Spec 033, T003: the assistant provider. Open and close, overlay closes on navigation while docked
// stays, the view follows the route handles, and the "Now looking at" rules of SPEC 11.4.
import { act, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AssistantProvider, useAssistant } from "../app/components/assistant/assistant-provider";
import { estateView, nodeView, plansView, vmTabView, vmView } from "../app/lib/views";

type Api = ReturnType<typeof useAssistant>;
let api: Api;

function Probe() {
  api = useAssistant();
  return (
    <output
      data-open={String(api.open)}
      data-card={api.card ?? "none"}
      data-view={api.view.name}
      data-minimised={String(api.minimised)}
    />
  );
}

function stubWidth(width: number) {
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

function setup(path: string, mode: "docked" | "overlay" = "docked") {
  const router = createMemoryRouter(
    [
      {
        path: "/",
        element: (
          <AssistantProvider initialMode={mode}>
            <Probe />
          </AssistantProvider>
        ),
        children: [
          { path: "estate", handle: { view: estateView }, element: null },
          { path: "plans", handle: { view: plansView }, element: null },
          { path: "ask", element: null },
          { path: "ask/:id", element: null },
          {
            path: "estate/vms/:vmid",
            handle: { view: vmView },
            loader: ({ params }) => ({ vm: { vmid: Number(params.vmid), name: "demo-web" } }),
            element: null,
            children: [
              { index: true, element: null },
              { path: "backups", handle: { view: vmTabView("backups") }, element: null },
            ],
          },
          {
            path: "estate/nodes/:node",
            handle: { view: nodeView },
            loader: ({ params }) => ({ node: { name: params.node } }),
            element: null,
          },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

async function go(router: ReturnType<typeof setup>, to: string) {
  await act(async () => {
    await router.navigate(to);
  });
}

const state = () => screen.getByRole("status");

beforeEach(() => stubWidth(1440));
afterEach(() => vi.restoreAllMocks());

describe("open and close", () => {
  it("starts closed, toggles open and closed, and remembers the opener", async () => {
    setup("/estate");
    expect(state().dataset.open).toBe("false");
    const opener = document.createElement("button");
    await act(async () => api.toggle(opener));
    expect(state().dataset.open).toBe("true");
    expect(api.openerRef.current).toBe(opener);
    await act(async () => api.toggle());
    expect(state().dataset.open).toBe("false");
  });

  it("is not offered on the Ask screen: toggling does nothing and entering closes it", async () => {
    const router = setup("/ask");
    expect(api.askScreen).toBe(true);
    await act(async () => api.toggle());
    expect(state().dataset.open).toBe("false");
    await go(router, "/estate");
    await act(async () => api.toggle());
    expect(state().dataset.open).toBe("true");
    await go(router, "/ask/c-1");
    expect(state().dataset.open).toBe("false");
  });
});

describe("navigation", () => {
  it("keeps a docked panel open across pages", async () => {
    const router = setup("/estate", "docked");
    await act(async () => api.toggle());
    await go(router, "/plans");
    await go(router, "/estate");
    expect(state().dataset.open).toBe("true");
  });

  it("closes an overlay on navigation, and reopening keeps the conversation", async () => {
    const router = setup("/estate", "overlay");
    await act(async () => api.toggle());
    await act(async () => api.noteAsked("c-1"));
    await go(router, "/plans");
    expect(state().dataset.open).toBe("false");
    await act(async () => api.toggle());
    expect(api.conversationId).toBe("c-1");
    expect(api.turnCount).toBe(1);
  });

  it("keeps the panel open across pages between 700 and 1000 px whatever the mode", async () => {
    stubWidth(820);
    const router = setup("/estate", "overlay");
    await act(async () => api.toggle());
    await go(router, "/plans");
    expect(state().dataset.open).toBe("true");
  });

  it("minimises the sheet on navigation under 700 px, and closes an empty one fully", async () => {
    stubWidth(390);
    const router = setup("/estate");
    expect(api.sheet).toBe(true);
    await act(async () => api.toggle());
    await act(async () => api.noteAsked("c-1"));
    await go(router, "/plans");
    expect(state().dataset.open).toBe("true");
    expect(state().dataset.minimised).toBe("true");
    await act(async () => api.restore());
    expect(state().dataset.minimised).toBe("false");
    await act(async () => api.newConversation());
    await go(router, "/estate");
    expect(state().dataset.open).toBe("false");
  });

  it("leaves a conversation alone when a page changes", async () => {
    const router = setup("/estate");
    await act(async () => api.toggle());
    await act(async () => api.noteAsked("c-1"));
    for (let i = 0; i < 5; i++) {
      await go(router, "/plans");
      await go(router, "/estate");
    }
    expect(api.turnCount).toBe(1);
    expect(api.conversationId).toBe("c-1");
  });
});

describe("mode", () => {
  it("starts from the loader's mode and toggles it, persisting the choice", async () => {
    setup("/estate", "docked");
    expect(api.mode).toBe("docked");
    await act(async () => api.toggleMode());
    expect(api.mode).toBe("overlay");
    expect(document.cookie).toContain("ip-assistant-mode=overlay");
    expect(localStorage.getItem("ip-assistant-mode")).toBe("overlay");
    await act(async () => api.setMode("docked"));
    expect(api.mode).toBe("docked");
  });
});

describe("view tracking", () => {
  it("names the view from the route handles and follows page changes", async () => {
    const router = setup("/estate");
    expect(state().dataset.view).toBe("Estate");
    await go(router, "/estate/vms/9001");
    expect(state().dataset.view).toBe("demo-web");
    await go(router, "/estate/vms/9001/backups");
    expect(state().dataset.view).toBe("demo-web · Backups tab");
    await go(router, "/estate/nodes/node-a");
    expect(state().dataset.view).toBe("node-a");
  });

  it("falls back to the section name for a page with no handle", async () => {
    const router = setup("/estate");
    await go(router, "/ask");
    expect(api.view.key).toBe("page");
  });
});

describe("the Now looking at card", () => {
  it("shows no card on an empty conversation (the Here I can card is its empty state)", async () => {
    const router = setup("/estate");
    await act(async () => api.toggle());
    expect(api.card).toBe("here");
    await go(router, "/plans");
    expect(api.card).toBe("here");
  });

  it("adds one card when the view differs from the last turn's, and no card for the same view", async () => {
    const router = setup("/estate");
    await act(async () => api.toggle());
    await act(async () => api.noteAsked("c-1"));
    expect(api.card).toBeNull();
    await go(router, "/plans");
    expect(api.card).toBe("now");
  });

  it("does not stack cards across several page changes, and removes it on return", async () => {
    const router = setup("/estate");
    await act(async () => api.toggle());
    await act(async () => api.noteAsked("c-1"));
    await go(router, "/plans");
    await go(router, "/estate/nodes/node-a");
    await go(router, "/estate/vms/9001");
    expect(api.card).toBe("now");
    expect(api.view.name).toBe("demo-web");
    await go(router, "/estate");
    expect(api.card).toBeNull();
  });

  it("adds no card when only the selection changes inside one view", async () => {
    const router = setup("/estate/nodes/node-a");
    await act(async () => api.toggle());
    await act(async () => api.noteAsked("c-1"));
    await go(router, "/estate/nodes/node-a?x=1");
    expect(api.card).toBeNull();
  });

  it("replaces the card with a marker line before the next turn when a question is asked", async () => {
    const router = setup("/estate");
    await act(async () => api.toggle());
    await act(async () => api.noteAsked("c-1"));
    await go(router, "/plans");
    expect(api.card).toBe("now");
    await act(async () => api.noteAsked("c-1"));
    expect(api.card).toBeNull();
    expect(api.markers).toEqual([{ beforeTurn: 1, name: "Plans" }]);
    expect(api.turnCount).toBe(2);
  });

  it("writes no marker when the question is asked in the same view", async () => {
    setup("/estate");
    await act(async () => api.toggle());
    await act(async () => api.noteAsked("c-1"));
    await act(async () => api.noteAsked("c-1"));
    expect(api.markers).toEqual([]);
  });

  it("starts clean on a new conversation, keeping the old conversation id out of the new one", async () => {
    setup("/estate");
    await act(async () => api.toggle());
    await act(async () => api.noteAsked("c-1"));
    const before = api.conversationKey;
    await act(async () => api.newConversation());
    expect(api.conversationId).toBeNull();
    expect(api.turnCount).toBe(0);
    expect(api.markers).toEqual([]);
    expect(api.card).toBe("here");
    expect(api.conversationKey).toBe(before + 1);
  });
});
