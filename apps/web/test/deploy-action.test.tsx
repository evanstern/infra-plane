// Spec 058 T010: the Deploy action on a stack's header, and the helpers behind it.
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  currentDeploy,
  isUpToDate,
  loadDeploysOrNull,
  rollbackOffer,
  shortRevision,
} from "../app/lib/deploys";
import { NO_RUNNER, PLAN_JSON, record, TWO_DEPLOYS } from "./deploy-fixtures";
import { BASE, layoutData, renderAt } from "./stack-fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("deploy helpers", () => {
  it("the current deploy is the newest that succeeded", () => {
    expect(currentDeploy([record({ outcome: "failed", id: "f" }), record()])?.id).toBe("dep-1");
    expect(currentDeploy([record({ outcome: "failed" })])).toBeNull();
    expect(currentDeploy([])).toBeNull();
  });

  it("is up to date only when the declared revision is the one that runs", () => {
    expect(isUpToDate(TWO_DEPLOYS)).toBe(true);
    expect(isUpToDate({ ...TWO_DEPLOYS, declaredRevision: "other" })).toBe(false);
    expect(isUpToDate({ deploys: [], declaredRevision: "x" })).toBe(false);
    expect(isUpToDate({ ...TWO_DEPLOYS, declaredRevision: null })).toBe(false);
  });

  it("offers a rollback on a successful deploy that is not current, and says why when it cannot", () => {
    const [current, earlier] = TWO_DEPLOYS.deploys;
    expect(rollbackOffer(TWO_DEPLOYS, current as never)).toBeNull();
    expect(rollbackOffer(TWO_DEPLOYS, earlier as never)).toEqual({ ok: true });
    const failed = record({ outcome: "failed", id: "f", revision: "bad" });
    expect(
      rollbackOffer({ ...TWO_DEPLOYS, deploys: [failed, ...TWO_DEPLOYS.deploys] }, failed),
    ).toBeNull();
    const noHistory = rollbackOffer({ ...TWO_DEPLOYS, history: false }, earlier as never);
    expect(noHistory).toMatchObject({ ok: false });
    expect(noHistory && !noHistory.ok && noHistory.reason).toContain("not a git checkout");
  });

  it("cuts a long revision to 12 characters", () => {
    expect(shortRevision("0123456789abcdef0123")).toBe("0123456789ab");
    expect(shortRevision("rev-2")).toBe("rev-2");
  });

  it("a failed read is null, not an error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("no", { status: 500 })),
    );
    expect(await loadDeploysOrNull("h", "s")).toBeNull();
  });
});

const withDeploys = (deploys: unknown) => ({ ...layoutData(), deploys });
const planFetch = (status = 201, body: unknown = PLAN_JSON) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(body, { status })),
  );

describe("Deploy on the stack header", () => {
  it("is absent when no runner serves the stack, and the Overview names the config key", async () => {
    renderAt(BASE, withDeploys(NO_RUNNER) as never);
    await screen.findByRole("table", { name: "Workloads" });
    expect(screen.queryByRole("button", { name: /^Deploy/ })).toBeNull();
    expect(document.querySelector('[data-slot="deploy-hint"]')?.textContent).toContain(
      "IP_DEPLOY_FILE",
    );
  });

  it("is absent, and says nothing, when the deploy read failed", async () => {
    renderAt(BASE, withDeploys(null) as never);
    await screen.findByRole("table", { name: "Workloads" });
    expect(screen.queryByRole("button", { name: /^Deploy/ })).toBeNull();
    expect(document.querySelector('[data-slot="deploy-hint"]')).toBeNull();
  });

  it("makes a plan for the declared revision and opens it, marked 'makes a plan'", async () => {
    planFetch(201, { ...PLAN_JSON, action: "stack.deploy" });
    const router = renderAt(
      BASE,
      withDeploys({ ...TWO_DEPLOYS, declaredRevision: "newer-revision" }) as never,
    );
    const button = await screen.findByRole("button", { name: "Deploy demo-shop" });
    expect(button.textContent).toContain("makes a plan");
    await userEvent.setup().click(button);
    await waitFor(() => expect(router.state.location.pathname).toBe("/plans/plan-9"));
    const call = vi.mocked(fetch).mock.calls[0];
    expect(call?.[0]).toBe("/api/plans");
    const init = call?.[1] as RequestInit;
    expect(JSON.parse(String(init.body))).toEqual({
      action: "stack.deploy",
      host: "docker-example-01",
      stack: "demo-shop",
      params: {},
    });
    expect(new Headers(init.headers).get("x-csrf-token")).toBe("tok-1");
  });

  it("says 'up to date' and offers no button when the declared revision already runs", async () => {
    renderAt(BASE, withDeploys(TWO_DEPLOYS) as never);
    await screen.findByRole("table", { name: "Workloads" });
    expect(screen.queryByRole("button", { name: /^Deploy/ })).toBeNull();
    expect(screen.getByText("Deploy: up to date")).toBeTruthy();
  });

  it("says 'up to date' and makes no plan when the server says so", async () => {
    planFetch(409, { error: { code: "deploy.up_to_date", message: "already runs" } });
    const router = renderAt(
      BASE,
      withDeploys({ ...TWO_DEPLOYS, declaredRevision: "newer-revision" }) as never,
    );
    await userEvent.setup().click(await screen.findByRole("button", { name: "Deploy demo-shop" }));
    await screen.findByText("Deploy: up to date");
    expect(router.state.location.pathname).toBe(BASE);
  });

  it("shows another refusal and stays put", async () => {
    planFetch(422, { error: { code: "precheck-failed", message: "no source holds the files" } });
    const router = renderAt(
      BASE,
      withDeploys({ ...TWO_DEPLOYS, declaredRevision: "newer-revision" }) as never,
    );
    await userEvent.setup().click(await screen.findByRole("button", { name: "Deploy demo-shop" }));
    await screen.findByText(/no source holds the files/);
    expect(router.state.location.pathname).toBe(BASE);
  });
});
