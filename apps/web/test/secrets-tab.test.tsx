// Spec 057 T010: the Secrets tab on stack and service pages, and the Inbox evidence body of
// secret.rotation-overdue. Registered through entity-tabs.ts, shown only when the entity has a row.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { evidenceBodyFor } from "../app/components/inbox/evidence-bodies";
import { SecretsTabPage } from "../app/components/secrets/secrets-tab";
import { SIGNED_OUT } from "../app/lib/api";
import { ENTITY_TABS } from "../app/lib/entity-tabs";
import { hasSecretRows, loadSecretsOrNull } from "../app/lib/secrets";
import { serviceTabs } from "../app/lib/services";
import { clientLoader as serviceLoader } from "../app/routes/estate.services.$service.secrets";
import { clientLoader as stackLoader } from "../app/routes/estate.stacks.$stack.secrets";
import { PLAN_ITEM } from "./inbox-fixture";
import { EMPTY_SECRETS, INLINE, inventory, OVERDUE } from "./secrets-fixtures";

const getSecrets = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getSecrets: (...a: unknown[]) => getSecrets(...a),
}));

beforeEach(() => {
  getSecrets.mockReset();
});
afterEach(cleanup);

describe("tab registration", () => {
  it("puts Secrets after Dependencies on stack and service", () => {
    for (const kind of ["stack", "service"] as const) {
      const ids = ENTITY_TABS[kind].map((t) => t.id);
      expect(ids.indexOf("secrets")).toBe(ids.indexOf("dependencies") + 1);
      expect(ENTITY_TABS[kind].find((t) => t.id === "secrets")?.path).toBe("secrets");
    }
  });

  it("the service tab list holds secrets only when asked", () => {
    const base = { backups: false, health: false, logs: false, docs: false };
    expect(serviceTabs(base)).toEqual(["overview", "changes"]);
    expect(serviceTabs({ ...base, secrets: true })).toEqual(["overview", "changes", "secrets"]);
  });
});

describe("the layout read", () => {
  it("is hidden for no rows, no source and a failed read", async () => {
    expect(hasSecretRows(EMPTY_SECRETS)).toBe(false);
    expect(hasSecretRows(null)).toBe(false);
    getSecrets.mockRejectedValue(new Error("boom"));
    expect(await loadSecretsOrNull("docker-example-01/shop")).toBeNull();
  });

  it("asks for the entity's own rows", async () => {
    getSecrets.mockResolvedValue(inventory());
    expect(hasSecretRows(await loadSecretsOrNull("docker-example-01/shop"))).toBe(true);
    expect(getSecrets).toHaveBeenLastCalledWith("docker-example-01/shop");
  });
});

describe("tab loaders", () => {
  it("ask for their own entity", async () => {
    getSecrets.mockResolvedValue(inventory());
    await stackLoader({ params: { stack: "docker-example-01/shop" } } as never);
    expect(getSecrets).toHaveBeenLastCalledWith("docker-example-01/shop");
    await serviceLoader({ params: { service: "shop" } } as never);
    expect(getSecrets).toHaveBeenLastCalledWith("shop");
  });
});

describe("SecretsTabPage", () => {
  const renderTab = (data: unknown) =>
    render(
      <MemoryRouter>
        <SecretsTabPage loaderData={data as never} />
      </MemoryRouter>,
    );

  it("lists the entity's secrets with their states and no Used by column", () => {
    renderTab(inventory({ rows: [OVERDUE, INLINE] }));
    const table = screen.getByRole("table", { name: "Secrets" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toEqual(["Secret", "State", "Manager entry", "Age", "Rule"]);
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(within(table).getByText("overdue")).toBeTruthy();
    expect(within(table).getByText("unmanaged")).toBeTruthy();
    expect(screen.getByRole("list", { name: "Sources" })).toBeTruthy();
  });

  it("shows the sign-in card when signed out", async () => {
    renderTab(SIGNED_OUT);
    await screen.findByRole("link", { name: /sign in/i });
  });
});

describe("secret evidence body", () => {
  const item = {
    ...PLAN_ITEM,
    id: `secret.rotation-overdue:${OVERDUE.key}`,
    kind: "secret.rotation-overdue",
  };
  const body = () => {
    const Body = evidenceBodyFor("secret.rotation-overdue");
    if (!Body) throw new Error("no body");
    return (
      <MemoryRouter>
        <Body item={item} />
      </MemoryRouter>
    );
  };

  it("is registered for secret.rotation-overdue", () => {
    expect(evidenceBodyFor("secret.rotation-overdue")).not.toBeNull();
  });

  it("shows the row the item names: age, rule and the stack that references it", async () => {
    getSecrets.mockResolvedValue(inventory());
    render(body());
    const table = await screen.findByRole("table", { name: "The secret" });
    expect(within(table).getByText("200 days")).toBeTruthy();
    expect(within(table).getByText(/every 90 days/)).toBeTruthy();
    expect(within(table).getByRole("link", { name: /demo-shop/ })).toBeTruthy();
    expect(within(table).getAllByRole("row")).toHaveLength(2);
  });

  it("says so when the secret is gone from the inventory", async () => {
    getSecrets.mockResolvedValue(inventory({ rows: [INLINE] }));
    render(body());
    await waitFor(() => expect(screen.getByText(/no longer in the inventory/i)).toBeTruthy());
  });

  it("says the read failed", async () => {
    getSecrets.mockImplementation(() => Promise.reject(new Error("boom")));
    render(body());
    await screen.findByText(/could not be read/i);
  });
});
