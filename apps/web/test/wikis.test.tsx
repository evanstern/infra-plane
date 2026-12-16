// Spec 121 T003: Settings → Wikis. The table (columns, origin, status, problems), the add/edit
// form (client checks, version sent, conflict kept open), and the row actions (disable, remove with
// its confirm text). The api module's wiki calls are mocked; nothing else is.
import type { WikiList, WikiView } from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WikisSection } from "../app/components/settings/wikis-section";
import { ApiError } from "../app/lib/api";
import { fieldsFromForm, formFromWiki } from "../app/lib/wikis";
import { renderSection } from "./settings-harness";

const getWikis = vi.fn();
const putWiki = vi.fn();
const removeWiki = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getWikis: (...a: unknown[]) => getWikis(...a),
  putWiki: (...a: unknown[]) => putWiki(...a),
  removeWiki: (...a: unknown[]) => removeWiki(...a),
}));

beforeEach(() => {
  for (const m of [getWikis, putWiki, removeWiki]) m.mockReset();
});
afterEach(cleanup);

const bundled: WikiView = {
  name: "app-docs",
  label: "App docs",
  origin: "bundled",
  adapter: null,
  path: null,
  versionConfig: null,
  version: "1.4.0",
  enabled: true,
  notes: 40,
  problems: [],
  status: "ok",
  recordVersion: null,
  overrides: {},
};
const fileWiki: WikiView = {
  name: "lab-wiki",
  label: "Lab wiki",
  origin: "file",
  adapter: "folder",
  path: "/wikis/lab",
  versionConfig: { basis: "fixed", value: "lab-1" },
  version: "lab-1",
  enabled: true,
  notes: 12,
  problems: [],
  status: "ok",
  recordVersion: null,
  overrides: {},
};
const appWiki: WikiView = {
  name: "notes-wiki",
  label: "Notes wiki",
  origin: "app",
  adapter: "folder",
  path: "/wikis/notes",
  versionConfig: { basis: "mtime" },
  version: "2026-12-12T10:00:00.000Z",
  enabled: true,
  notes: 3,
  problems: [{ note: "bad", message: "bad.md: no front matter" }],
  status: "problems",
  recordVersion: 2,
  overrides: {
    label: "Notes wiki",
    adapter: "folder",
    path: "/wikis/notes",
    version: { basis: "mtime" },
  },
};
const goneWiki: WikiView = {
  ...fileWiki,
  name: "gone-wiki",
  label: "Gone wiki",
  path: "/wikis/gone",
  version: null,
  notes: 0,
  status: "unreadable",
  problems: [{ note: null, message: "wiki gone-wiki: cannot read the wiki folder" }],
};

const list = (wikis: WikiView[] = [bundled, fileWiki, appWiki, goneWiki]): WikiList => ({ wikis });

async function show(l: WikiList) {
  getWikis.mockResolvedValue(l);
  await renderSection("wikis", <WikisSection csrf="tok-1" />);
}
const rowOf = (name: string) => screen.getByRole("listitem", { name });
async function openEdit(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(within(rowOf(name)).getByRole("button", { name: "Edit" }));
  return screen.findByRole("dialog");
}

describe("the rows", () => {
  it("shows the label and a state in words per wiki; the rest is in Edit or Details", async () => {
    const user = userEvent.setup();
    await show(list());
    expect(within(rowOf("app-docs")).getByText("No problems.")).toBeTruthy();
    expect(within(rowOf("lab-wiki")).getByText("Lab wiki")).toBeTruthy();
    expect(within(rowOf("notes-wiki")).getByText("1 problem.")).toBeTruthy();
    expect(within(rowOf("notes-wiki")).queryByText("bad.md: no front matter")).toBeNull();
    expect(
      within(rowOf("notes-wiki")).queryByRole("button", { name: /Disable|Remove|Reset/ }),
    ).toBeNull();
    expect(within(rowOf("app-docs")).queryByRole("button", { name: "Edit" })).toBeNull();

    await user.click(within(rowOf("app-docs")).getByRole("button", { name: "Details" }));
    const b = within(await screen.findByRole("dialog"));
    expect(b.getByText("bundled")).toBeTruthy();
    expect(b.getByText("40")).toBeTruthy();
    expect(b.getByText("1.4.0")).toBeTruthy();
    await user.click(b.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    const f = within(await openEdit(user, "lab-wiki"));
    expect(f.getByText("wikis file")).toBeTruthy();
    expect(f.getByText("lab-1")).toBeTruthy();
    await user.click(f.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    const a = within(await openEdit(user, "notes-wiki"));
    expect(a.getByText("bad.md: no front matter")).toBeTruthy();
    expect(a.getAllByText("app").length).toBeGreaterThan(0);
  });

  it("lists an unreadable wiki with its problem, beside the wikis that work", async () => {
    const user = userEvent.setup();
    await show(list());
    expect(within(rowOf("gone-wiki")).getByText("Cannot be read.")).toBeTruthy();
    expect(within(rowOf("lab-wiki")).getByText("No problems.")).toBeTruthy();
    const g = within(await openEdit(user, "gone-wiki"));
    expect(g.getByText(/cannot read the wiki folder/)).toBeTruthy();
    expect(g.getByText("not read")).toBeTruthy();
  });

  it("says no other wiki is set up when only the bundled one exists", async () => {
    await show(list([bundled]));
    expect(screen.getByText("No other wiki is set up yet.")).toBeTruthy();
  });

  it("says when the list could not be loaded", async () => {
    getWikis.mockRejectedValue(new Error("down"));
    render(<WikisSection csrf="tok-1" />);
    expect(await screen.findByText("Wikis could not be loaded.")).toBeTruthy();
  });
});

describe("the add form", () => {
  it("checks the fields in the browser and sends nothing", async () => {
    const user = userEvent.setup();
    await show(list([bundled]));
    await user.click(screen.getByRole("button", { name: "Add wiki" }));
    await user.type(screen.getByLabelText("Name"), "Lab_Wiki");
    await user.type(screen.getByLabelText("Folder"), "relative");
    await user.click(screen.getByRole("button", { name: "Save wiki" }));
    expect(screen.getByText(/lower-case words joined by hyphens/)).toBeTruthy();
    expect(screen.getByText("A label is required.")).toBeTruthy();
    expect(screen.getByText(/absolute path inside the container/)).toBeTruthy();
    expect(putWiki).not.toHaveBeenCalled();
  });

  it("creates a wiki with every field and a null version, then reloads", async () => {
    const user = userEvent.setup();
    await show(list([bundled]));
    putWiki.mockResolvedValue(fileWiki);
    await user.click(screen.getByRole("button", { name: "Add wiki" }));
    await user.type(screen.getByLabelText("Name"), "lab-wiki");
    await user.type(screen.getByLabelText("Label"), "Lab wiki");
    await user.type(screen.getByLabelText("Folder"), "/wikis/lab");
    await user.click(screen.getByLabelText("Fixed text"));
    await user.type(screen.getByLabelText("Version text"), "lab-1");
    await user.click(screen.getByRole("button", { name: "Save wiki" }));
    await waitFor(() =>
      expect(putWiki).toHaveBeenCalledWith(
        "lab-wiki",
        {
          label: "Lab wiki",
          adapter: "folder",
          path: "/wikis/lab",
          version: { basis: "fixed", value: "lab-1" },
        },
        null,
        "tok-1",
      ),
    );
    await waitFor(() => expect(getWikis).toHaveBeenCalledTimes(2));
  });

  it("keeps the form open with the edits on a conflict, and Reload refetches", async () => {
    const user = userEvent.setup();
    await show(list());
    putWiki.mockRejectedValue(new ApiError("conflict", 409, "wiki.conflict"));
    await openEdit(user, "notes-wiki");
    const label = screen.getByLabelText("Label");
    await user.clear(label);
    await user.type(label, "Renamed");
    await user.click(screen.getByRole("button", { name: "Save wiki" }));
    expect(await screen.findByText("Someone changed this wiki; reload")).toBeTruthy();
    expect((screen.getByLabelText("Label") as HTMLInputElement).value).toBe("Renamed");
    expect(putWiki).toHaveBeenCalledWith(
      "notes-wiki",
      expect.objectContaining({ label: "Renamed" }),
      2,
      "tok-1",
    );
    await user.click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(getWikis).toHaveBeenCalledTimes(2));
  });
});

describe("row actions", () => {
  it("disables with the record's version, keeping its overrides", async () => {
    const user = userEvent.setup();
    await show(list());
    putWiki.mockResolvedValue({ ...appWiki, enabled: false, status: "disabled" });
    await user.click(
      within(await openEdit(user, "notes-wiki")).getByRole("button", { name: "Disable" }),
    );
    await waitFor(() =>
      expect(putWiki).toHaveBeenCalledWith(
        "notes-wiki",
        { ...appWiki.overrides, enabled: false },
        2,
        "tok-1",
      ),
    );
  });

  it("disables a file wiki that has no record yet by creating one", async () => {
    const user = userEvent.setup();
    await show(list());
    putWiki.mockResolvedValue({ ...fileWiki, enabled: false, status: "disabled" });
    const dialog = await openEdit(user, "lab-wiki");
    await user.click(within(dialog).getByRole("button", { name: "Disable" }));
    await waitFor(() =>
      expect(putWiki).toHaveBeenCalledWith("lab-wiki", { enabled: false }, null, "tok-1"),
    );
    expect(within(dialog).queryByRole("button", { name: /Remove|Reset/ })).toBeNull();
  });

  it("removes an app wiki after a confirm that says the folder is not touched", async () => {
    const user = userEvent.setup();
    await show(list());
    removeWiki.mockResolvedValue({ name: "notes-wiki", removed: appWiki.overrides, wiki: null });
    await user.click(
      within(await openEdit(user, "notes-wiki")).getByRole("button", { name: "Remove" }),
    );
    expect(screen.getByText(/The folder is not touched/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Remove wiki" }));
    await waitFor(() => expect(removeWiki).toHaveBeenCalledWith("notes-wiki", 2, "tok-1"));
  });

  it("resets a file wiki that has an override to the file's values", async () => {
    const user = userEvent.setup();
    const overridden: WikiView = {
      ...fileWiki,
      recordVersion: 1,
      overrides: { label: "Lab (app)" },
    };
    await show(list([bundled, overridden]));
    const edit = await openEdit(user, "lab-wiki");
    expect(within(edit).getByText("app override")).toBeTruthy();
    await user.click(within(edit).getByRole("button", { name: "Reset" }));
    expect(screen.getByText(/goes back to its entry in the wikis file/)).toBeTruthy();
    expect(screen.getByText(/The app drops label\./)).toBeTruthy();
  });
});

describe("form helpers", () => {
  it("send only what differs from the file for a file wiki", () => {
    const form = { ...formFromWiki(fileWiki), label: "Lab (app)" };
    expect(fieldsFromForm(form, fileWiki)).toEqual({ ok: true, fields: { label: "Lab (app)" } });
  });

  it("keep the fields the record already sets", () => {
    const form = formFromWiki(appWiki);
    expect(fieldsFromForm(form, appWiki)).toEqual({ ok: true, fields: appWiki.overrides });
  });

  it("refuse the bundled name with its own sentence", () => {
    const form = { ...formFromWiki(null), name: "app-docs", label: "x", path: "/a" };
    const r = fieldsFromForm(form, null);
    expect(r.ok).toBe(false);
    expect(r.ok ? "" : r.errors.name).toMatch(/bundled/);
  });
});
