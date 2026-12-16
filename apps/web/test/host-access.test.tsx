// Spec 064 T003: Settings → Host access. The table (columns, source marks, status), the read-only
// notes, the add/edit form (key NAMES only, client checks, version sent, conflict kept open), and
// the row actions (test, disable, enable, reset with its confirm text). The api module's host
// access calls are mocked; nothing else is.
import type { HostAccessList, HostAccessView } from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HostAccessSection } from "../app/components/settings/host-access-section";
import { ApiError } from "../app/lib/api";
import { fieldsFromForm, formFromHost, overrideNames } from "../app/lib/host-access";
import { renderSection } from "./settings-harness";

const getHostAccess = vi.fn();
const putHostAccess = vi.fn();
const disableHostAccess = vi.fn();
const enableHostAccess = vi.fn();
const resetHostAccess = vi.fn();
const testHostAccess = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getHostAccess: (...a: unknown[]) => getHostAccess(...a),
  putHostAccess: (...a: unknown[]) => putHostAccess(...a),
  disableHostAccess: (...a: unknown[]) => disableHostAccess(...a),
  enableHostAccess: (...a: unknown[]) => enableHostAccess(...a),
  resetHostAccess: (...a: unknown[]) => resetHostAccess(...a),
  testHostAccess: (...a: unknown[]) => testHostAccess(...a),
}));

beforeEach(() => {
  for (const m of [
    getHostAccess,
    putHostAccess,
    disableHostAccess,
    enableHostAccess,
    resetHostAccess,
    testHostAccess,
  ]) {
    m.mockReset();
  }
});
afterEach(cleanup);

const LINE = `vm-5.example.internal ssh-ed25519 ${"E".repeat(43)}`;
const allSources = (s: "file" | "app" | null) => ({
  address: s,
  port: s,
  hygieneUser: s,
  hygieneKey: s,
  hygieneSudo: s,
  patchUser: null,
  drillUser: null,
  drillKey: null,
  patchKey: null,
  runbookUser: null,
  runbookKey: null,
  knownHosts: s,
  enabled: s,
});

const fileHost: HostAccessView = {
  entity: "vm:9001",
  origin: "file",
  version: null,
  address: "vm-1.example.internal",
  port: 22,
  hygiene: { user: "ip-hygiene", keyRef: { kind: "env", name: "IP_KEY_HYGIENE" }, sudo: false },
  patch: null,
  drill: null,
  runbook: null,
  knownHosts: [],
  knownHostsPath: "/etc/ip/known_hosts",
  enabled: true,
  sources: allSources("file"),
  status: "ok",
  overrides: {},
};
const appHost: HostAccessView = {
  entity: "vm:9005",
  origin: "app",
  version: 2,
  address: "vm-5.example.internal",
  port: 2222,
  hygiene: { user: "ip-hygiene", keyRef: { kind: "env", name: "IP_KEY_HYGIENE" }, sudo: true },
  patch: { user: "ip-patch", keyRef: { kind: "env", name: "IP_KEY_PATCH" } },
  drill: { user: "ip-drill", keyRef: { kind: "env", name: "IP_KEY_DRILL" } },
  runbook: null,
  knownHosts: [LINE],
  knownHostsPath: null,
  enabled: true,
  sources: {
    ...allSources("app"),
    patchUser: "app",
    patchKey: "app",
    drillUser: "app",
    drillKey: "app",
  },
  status: "key-not-available:IP_KEY_PATCH",
  overrides: {
    address: "vm-5.example.internal",
    port: 2222,
    hygiene: { user: "ip-hygiene", keyRef: { kind: "env", name: "IP_KEY_HYGIENE" }, sudo: true },
    patch: { user: "ip-patch", keyRef: { kind: "env", name: "IP_KEY_PATCH" } },
    drill: { user: "ip-drill", keyRef: { kind: "env", name: "IP_KEY_DRILL" } },
    knownHosts: [LINE],
  },
};

const list = (over: Partial<HostAccessList> = {}): HostAccessList => ({
  mode: "ssh",
  readOnly: false,
  note: null,
  hosts: [fileHost, appHost],
  ...over,
});

async function show(l: HostAccessList) {
  getHostAccess.mockResolvedValue(l);
  await renderSection("host-access", <HostAccessSection csrf="tok-1" />);
}
const rowOf = (entity: string) => screen.getByRole("listitem", { name: entity });
async function openEdit(user: ReturnType<typeof userEvent.setup>, entity: string) {
  await user.click(within(rowOf(entity)).getByRole("button", { name: "Edit" }));
  return screen.findByRole("dialog");
}

describe("the rows", () => {
  it("shows one line per host: name, a sentence, Test and Edit; the rest is in Edit", async () => {
    const user = userEvent.setup();
    await show(list());
    const r1 = within(rowOf("vm:9001"));
    expect(r1.getByText("Not tested yet.")).toBeTruthy();
    expect(r1.getByRole("button", { name: "Test" })).toBeTruthy();
    expect(r1.getByRole("button", { name: "Edit" })).toBeTruthy();
    expect(r1.queryByText(/vm-1\.example\.internal/)).toBeNull();
    expect(r1.queryByRole("button", { name: /Reset|Disable/ })).toBeNull();

    const r2 = within(rowOf("vm:9005"));
    expect(r2.getByText("Key not available: IP_KEY_PATCH.")).toBeTruthy();
    expect(r2.getByText("Fails")).toBeTruthy();

    const dialog = await openEdit(user, "vm:9005");
    expect(within(dialog).getByText("vm-5.example.internal:2222")).toBeTruthy();
    expect(within(dialog).getByText(/ip-patch \(IP_KEY_PATCH\)/)).toBeTruthy();
    expect(within(dialog).getByText("no host commands")).toBeTruthy();
    expect(within(dialog).getAllByText("app").length).toBeGreaterThan(0);
  });

  it("words each status", async () => {
    await show(
      list({
        hosts: [
          { ...fileHost, status: "host-key-unknown" },
          { ...appHost, enabled: false, status: "disabled" },
        ],
      }),
    );
    expect(within(rowOf("vm:9001")).getByText("Host key not yet trusted.")).toBeTruthy();
    expect(within(rowOf("vm:9005")).getByText("Disabled.")).toBeTruthy();
  });
});

describe("read-only", () => {
  it("says so in demo mode, with no edit actions", async () => {
    await show(list({ mode: "fake", readOnly: true, hosts: [] }));
    expect(screen.getByText("Host access is read-only in demo mode")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Add host/ })).toBeNull();
  });

  it("says hygiene is not configured when there is none", async () => {
    await show(list({ mode: "none", readOnly: true, hosts: [] }));
    expect(screen.getByText("Host hygiene is not configured")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Add host/ })).toBeNull();
  });

  it("keeps the rows but drops the actions when hosts are listed read-only", async () => {
    await show(list({ mode: "fake", readOnly: true }));
    expect(rowOf("vm:9001")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Test" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Test all" })).toBeNull();
  });
});

describe("row actions", () => {
  it("tests a connection and says in words that it signs in", async () => {
    const user = userEvent.setup();
    await show(list());
    testHostAccess.mockResolvedValue({
      entity: "vm:9001",
      result: "ok",
      detail: null,
      at: "2026-12-12T10:00:00Z",
    });
    await user.click(within(rowOf("vm:9001")).getByRole("button", { name: "Test" }));
    expect(testHostAccess).toHaveBeenCalledWith("vm:9001", "tok-1");
    expect(await within(rowOf("vm:9001")).findByText("Signs in.")).toBeTruthy();
    expect(within(rowOf("vm:9001")).getByText("Passes")).toBeTruthy();
  });

  it("says a failed test with its detail and a fail mark", async () => {
    const user = userEvent.setup();
    await show(list({ hosts: [fileHost] }));
    testHostAccess.mockResolvedValue({
      entity: "vm:9001",
      result: "permission-denied",
      detail: "the runbook account is refused",
      at: "2026-12-12T10:00:00Z",
    });
    await user.click(within(rowOf("vm:9001")).getByRole("button", { name: "Test" }));
    expect(
      await within(rowOf("vm:9001")).findByText("Fails: the runbook account is refused."),
    ).toBeTruthy();
    expect(within(rowOf("vm:9001")).getByText("Fails")).toBeTruthy();
  });

  it("Test all tests every enabled host one after another and announces the tally", async () => {
    const user = userEvent.setup();
    await show(
      list({
        hosts: [
          fileHost,
          appHost,
          { ...appHost, entity: "vm:9007", enabled: false, status: "disabled" },
        ],
      }),
    );
    testHostAccess.mockImplementation(async (entity: string) => ({
      entity,
      result: entity === "vm:9001" ? "ok" : "permission-denied",
      detail: null,
      at: "2026-12-12T10:00:00Z",
    }));
    await user.click(screen.getByRole("button", { name: "Test all" }));
    await waitFor(() => expect(testHostAccess).toHaveBeenCalledTimes(2));
    expect(testHostAccess.mock.calls.map((c) => c[0])).toEqual(["vm:9001", "vm:9005"]);
    const live = await screen.findByText("Tested 2 hosts: 1 pass, 1 fails.");
    expect(live.getAttribute("role")).toBe("status");
    expect(within(rowOf("vm:9001")).getByText("Signs in.")).toBeTruthy();
  });

  it("disables with the record's version and reloads", async () => {
    const user = userEvent.setup();
    await show(list());
    disableHostAccess.mockResolvedValue({ ...appHost, enabled: false });
    const dialog = await openEdit(user, "vm:9005");
    await user.click(within(dialog).getByRole("button", { name: "Disable" }));
    await waitFor(() => expect(disableHostAccess).toHaveBeenCalledWith("vm:9005", 2, "tok-1"));
    await waitFor(() => expect(getHostAccess).toHaveBeenCalledTimes(2));
  });

  it("offers Enable on a disabled host", async () => {
    const user = userEvent.setup();
    await show(list({ hosts: [{ ...appHost, enabled: false, status: "disabled" }] }));
    enableHostAccess.mockResolvedValue(appHost);
    const dialog = await openEdit(user, "vm:9005");
    await user.click(within(dialog).getByRole("button", { name: "Enable" }));
    await waitFor(() => expect(enableHostAccess).toHaveBeenCalledWith("vm:9005", 2, "tok-1"));
  });

  it("confirms a reset of an app-only host by naming that it is removed", async () => {
    const user = userEvent.setup();
    await show(list());
    resetHostAccess.mockResolvedValue({ entity: "vm:9005", removed: {}, host: null });
    const edit = await openEdit(user, "vm:9005");
    await user.click(within(edit).getByRole("button", { name: "Reset" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toMatch(/only in the app/);
    expect(dialog.textContent).toMatch(/removed/);
    expect(resetHostAccess).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: /Remove host/ }));
    await waitFor(() => expect(resetHostAccess).toHaveBeenCalledWith("vm:9005", 2, "tok-1"));
  });

  it("confirms a reset of a file host by naming what is dropped", async () => {
    const user = userEvent.setup();
    const overridden: HostAccessView = {
      ...fileHost,
      version: 3,
      patch: { user: "ip-patch", keyRef: { kind: "env", name: "IP_KEY_PATCH" } },
      overrides: { patch: { user: "ip-patch", keyRef: { kind: "env", name: "IP_KEY_PATCH" } } },
    };
    await show(list({ hosts: [overridden] }));
    const edit = await openEdit(user, "vm:9001");
    await user.click(within(edit).getByRole("button", { name: "Reset" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toMatch(/the patch account/);
    expect(dialog.textContent).toMatch(/hosts file/);
  });

  it("offers no Reset for a file host the app holds no record for", async () => {
    const user = userEvent.setup();
    await show(list());
    const dialog = await openEdit(user, "vm:9001");
    expect(within(dialog).queryByRole("button", { name: "Reset" })).toBeNull();
  });
});

describe("the form", () => {
  it("explains the key name field, links the docs and has no secret input", async () => {
    const user = userEvent.setup();
    await show(list());
    await user.click(screen.getByRole("button", { name: /Add host/ }));
    const form = await screen.findByRole("form", { name: "Host access" });
    expect(within(form).getAllByLabelText("Key variable name").length).toBe(4);
    expect(form.textContent).toContain(
      "The name of the environment variable that holds the private key. The key itself stays in your deployment config (from Vaultwarden); never paste a key here.",
    );
    const link = within(form).getAllByRole("link", { name: /docs\/host-hygiene\.md/ })[0];
    expect(link?.getAttribute("href")).toContain("docs/host-hygiene.md");
    expect(form.querySelector('input[type="password"]')).toBeNull();
  });

  it("has the drill account fields, filled from the host, and sends them on save", async () => {
    const user = userEvent.setup();
    await show(list());
    putHostAccess.mockResolvedValue(appHost);
    await user.click(within(rowOf("vm:9005")).getByRole("button", { name: /Edit/ }));
    const form = await screen.findByRole("form", { name: "Host access" });
    const drillUser = within(form).getByLabelText("Drill user (optional)") as HTMLInputElement;
    expect(drillUser.value).toBe("ip-drill");
    expect(form.textContent).toContain("owns the drill base folder");
    const keys = within(form).getAllByLabelText("Key variable name") as HTMLInputElement[];
    expect(keys[2]?.value).toBe("IP_KEY_DRILL");
    await user.clear(keys[2] as HTMLElement);
    await user.type(keys[2] as HTMLElement, "IP_KEY_DRILL_2");
    await user.click(within(form).getByRole("button", { name: "Save host" }));
    await waitFor(() => expect(putHostAccess).toHaveBeenCalledTimes(1));
    expect(putHostAccess.mock.calls[0]?.[1]).toMatchObject({
      drill: { user: "ip-drill", keyRef: { kind: "env", name: "IP_KEY_DRILL_2" } },
    });
  });

  it("refuses a bad key name and a bad known-hosts line, and sends nothing", async () => {
    const user = userEvent.setup();
    await show(list());
    await user.click(screen.getByRole("button", { name: /Add host/ }));
    const form = await screen.findByRole("form", { name: "Host access" });
    // Paste rather than type: typing re-renders the four-account form per character, and this
    // test ran past its 5 s limit on a loaded CI runner (PR 141).
    const fill = async (field: HTMLElement, text: string) => {
      await user.click(field);
      await user.paste(text);
    };
    await fill(within(form).getByLabelText("Entity"), "vm:9006");
    await fill(within(form).getByLabelText("Address"), "vm-6.example.internal");
    await fill(within(form).getByLabelText("Hygiene user"), "ip-hygiene");
    await fill(within(form).getAllByLabelText("Key variable name")[0] as HTMLElement, "not a name");
    await fill(within(form).getByLabelText("Known hosts"), "garbage");
    await user.click(within(form).getByRole("button", { name: "Save host" }));
    expect(putHostAccess).not.toHaveBeenCalled();
    expect(within(form).getAllByText(/environment variable name/).length).toBeGreaterThan(0);
    expect(form.textContent).toContain("must be an OpenSSH known_hosts line");
  });

  it("creates a host with a null version", async () => {
    const user = userEvent.setup();
    await show(list());
    putHostAccess.mockResolvedValue(appHost);
    await user.click(screen.getByRole("button", { name: /Add host/ }));
    const form = await screen.findByRole("form", { name: "Host access" });
    await user.type(within(form).getByLabelText("Entity"), "vm:9006");
    await user.type(within(form).getByLabelText("Address"), "vm-6.example.internal");
    await user.type(within(form).getByLabelText("Hygiene user"), "ip-hygiene");
    await user.type(
      within(form).getAllByLabelText("Key variable name")[0] as HTMLElement,
      "IP_KEY_HYGIENE",
    );
    // Paste the long known-hosts line: typing it key by key re-renders the four-account form
    // per character and timed out on CI runners.
    await user.click(within(form).getByLabelText("Known hosts"));
    await user.paste(LINE);
    await user.click(within(form).getByRole("button", { name: "Save host" }));
    await waitFor(() => expect(putHostAccess).toHaveBeenCalledTimes(1));
    const [entity, fields, version, csrf] = putHostAccess.mock.calls[0] as unknown[];
    expect(entity).toBe("vm:9006");
    expect(version).toBeNull();
    expect(csrf).toBe("tok-1");
    expect(fields).toMatchObject({
      address: "vm-6.example.internal",
      port: 22,
      hygiene: { user: "ip-hygiene", keyRef: { kind: "env", name: "IP_KEY_HYGIENE" } },
      knownHosts: [LINE],
    });
  });

  it("edits with the version it saw, and on a conflict says so and stays open", async () => {
    const user = userEvent.setup();
    await show(list());
    putHostAccess.mockRejectedValue(
      new ApiError("Request failed (409)", 409, "host_access.conflict", { current: appHost }),
    );
    await user.click(within(rowOf("vm:9005")).getByRole("button", { name: /Edit/ }));
    const form = await screen.findByRole("form", { name: "Host access" });
    const address = within(form).getByLabelText("Address");
    await user.clear(address);
    await user.type(address, "vm-55.example.internal");
    await user.click(within(form).getByRole("button", { name: "Save host" }));
    await waitFor(() => expect(putHostAccess).toHaveBeenCalled());
    expect(putHostAccess.mock.calls[0]?.[2]).toBe(2);
    expect((await within(form).findByRole("alert")).textContent).toContain(
      "Someone changed this host; reload",
    );
    expect(screen.getByRole("form", { name: "Host access" })).toBeTruthy();
    expect((within(form).getByLabelText("Address") as HTMLInputElement).value).toBe(
      "vm-55.example.internal",
    );
  });
});

describe("fieldsFromForm", () => {
  it("keeps a file host's values out of the record unless the editor changes them", () => {
    const form = { ...formFromHost(fileHost), patchUser: "ip-patch", patchKey: "IP_KEY_PATCH" };
    form.knownHosts = LINE;
    const r = fieldsFromForm(form, fileHost);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fields.address).toBeUndefined();
    expect(r.fields.patch).toEqual({
      user: "ip-patch",
      keyRef: { kind: "env", name: "IP_KEY_PATCH" },
    });
  });

  it("allows an empty known-hosts box for a host that has a file path", () => {
    const r = fieldsFromForm(formFromHost(fileHost), fileHost);
    expect(r.ok).toBe(true);
  });

  it("sends the drill account when both fields are filled, and drops it when both are empty", () => {
    const filled = {
      ...formFromHost(appHost),
      drillUser: "ip-drill-2",
      drillKey: "IP_KEY_DRILL_2",
    };
    const r = fieldsFromForm(filled, appHost);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.fields.drill).toEqual({
        user: "ip-drill-2",
        keyRef: { kind: "env", name: "IP_KEY_DRILL_2" },
      });
    }
    const cleared = fieldsFromForm(
      { ...formFromHost(appHost), drillUser: "", drillKey: "" },
      appHost,
    );
    expect(cleared.ok).toBe(true);
    if (cleared.ok) expect(cleared.fields.drill).toBeUndefined();
  });

  it("reads the drill account into the form", () => {
    expect(formFromHost(appHost)).toMatchObject({
      drillUser: "ip-drill",
      drillKey: "IP_KEY_DRILL",
    });
    expect(formFromHost(fileHost)).toMatchObject({ drillUser: "", drillKey: "" });
  });

  it("wants both drill fields or neither", () => {
    const r = fieldsFromForm({ ...formFromHost(fileHost), drillKey: "IP_KEY_DRILL" }, fileHost);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.drillUser).toMatch(/both a user and a key variable name/);
  });

  it("names the drill account among what a reset drops", () => {
    expect(overrideNames(appHost.overrides)).toContain("the drill account");
  });

  it("sends the runbook account when both fields are filled, drops it when both are empty", () => {
    const filled = {
      ...formFromHost(fileHost),
      runbookUser: "ip-runbook",
      runbookKey: "IP_KEY_RB",
    };
    const r = fieldsFromForm(filled, fileHost);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.fields.runbook).toEqual({
        user: "ip-runbook",
        keyRef: { kind: "env", name: "IP_KEY_RB" },
      });
    }
    const cleared = fieldsFromForm(formFromHost(fileHost), fileHost);
    if (cleared.ok) expect(cleared.fields.runbook).toBeUndefined();
  });

  it("wants both runbook fields or neither", () => {
    const r = fieldsFromForm({ ...formFromHost(fileHost), runbookKey: "IP_KEY_RB" }, fileHost);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.runbookUser).toMatch(/both a user and a key variable name/);
  });

  it("names the runbook account among what a reset drops", () => {
    const host = {
      ...appHost.overrides,
      runbook: { user: "ip-runbook", keyRef: { kind: "env" as const, name: "IP_KEY_RB" } },
    };
    expect(overrideNames(host)).toContain("the runbook account");
  });

  it("wants both patch fields or neither", () => {
    const r = fieldsFromForm({ ...formFromHost(fileHost), patchUser: "ip-patch" }, fileHost);
    expect(r.ok).toBe(false);
  });
});
