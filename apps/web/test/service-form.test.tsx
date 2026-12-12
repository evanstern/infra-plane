// Spec 046 T014: the edit form and "Add a service": a record write with CSRF, the stored version
// carried, and a conflict shown with the current entry.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ServiceForm } from "../app/components/service-form";
import NewServicePage from "../app/routes/estate.services.new";
import { shopEntry } from "./coverage-fixtures";

const Page = NewServicePage as unknown as (props: { loaderData: unknown }) => React.ReactNode;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderForm(initial: typeof shopEntry | null, onSaved = vi.fn(), onCancel = vi.fn()) {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "tok-1" }),
        element: <ServiceForm initial={initial} onSaved={onSaved} onCancel={onCancel} />,
      },
    ],
    { initialEntries: ["/"] },
  );
  render(<RouterProvider router={router} />);
  return { onSaved, onCancel };
}

const saved = { ...shopEntry, purpose: "Sells more.", version: 4 };

function stubPut(response: Response) {
  const fetchMock = vi.fn(async () => response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const sent = (fetchMock: ReturnType<typeof stubPut>) => {
  const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  return {
    url,
    method: init.method,
    csrf: new Headers(init.headers).get("x-csrf-token"),
    body: JSON.parse(String(init.body)),
  };
};

describe("Edit facts", () => {
  it("starts from the entry, with the name fixed", async () => {
    renderForm(shopEntry);
    await screen.findByRole("form", { name: "Service facts" });
    expect((screen.getByLabelText("Name") as HTMLInputElement).readOnly).toBe(true);
    expect((screen.getByLabelText("Display name") as HTMLInputElement).value).toBe("The shop");
    expect((screen.getByLabelText("Placement") as HTMLSelectElement).value).toBe("stack");
    expect((screen.getByLabelText("Placement value") as HTMLInputElement).value).toBe(
      "docker-example-01/demo-shop",
    );
    expect((screen.getByLabelText("Document title 2") as HTMLInputElement).value).toBe(
      "Design note",
    );
    expect((screen.getByLabelText("Backup subject") as HTMLInputElement).value).toBe(
      "service:shop",
    );
  });

  it("saves with PUT, the CSRF token and the version it saw, then reports the saved entry", async () => {
    const fetchMock = stubPut(Response.json(saved));
    const { onSaved } = renderForm(shopEntry);
    const purpose = await screen.findByLabelText("Purpose");
    await userEvent.clear(purpose);
    await userEvent.type(purpose, "Sells more.");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved));
    const call = sent(fetchMock);
    expect(call).toMatchObject({ url: "/api/services/shop", method: "PUT", csrf: "tok-1" });
    expect(call.body).toMatchObject({ purpose: "Sells more.", expectedVersion: 3 });
    expect(call.body.placement).toEqual({ stack: "docker-example-01/demo-shop" });
  });

  it("refuses bad input per field and sends nothing", async () => {
    const fetchMock = stubPut(Response.json(saved));
    renderForm(shopEntry);
    const value = await screen.findByLabelText("Placement value");
    await userEvent.clear(value);
    await userEvent.type(value, "nostack");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Write the stack as <host>/<stack>.")).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows a conflict with the stored entry, keeps the edits, and retries against the stored version", async () => {
    const stored = {
      ...shopEntry,
      purpose: "Someone else wrote this.",
      version: 5,
      updatedBy: "grace@example.internal",
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json(
          {
            error: {
              code: "catalog.conflict",
              message: "The catalog entry changed.",
              details: { current: stored },
            },
          },
          { status: 409 },
        ),
      )
      .mockResolvedValueOnce(Response.json({ ...stored, version: 6 }));
    vi.stubGlobal("fetch", fetchMock);
    const { onSaved } = renderForm(shopEntry);
    const purpose = await screen.findByLabelText("Purpose");
    await userEvent.clear(purpose);
    await userEvent.type(purpose, "My edit.");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Someone else saved this service first");
    expect(alert.textContent).toContain("version 5");
    expect(alert.textContent).toContain("grace@example.internal");
    expect(alert.textContent).toContain("Someone else wrote this.");
    expect((screen.getByLabelText("Purpose") as HTMLTextAreaElement).value).toBe("My edit.");

    // Saving again without loading the stored version would conflict again; loading it takes the
    // stored values and its version.
    await userEvent.click(within(alert).getByRole("button", { name: "Load the stored version" }));
    expect((screen.getByLabelText("Purpose") as HTMLTextAreaElement).value).toBe(
      "Someone else wrote this.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const [, init] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body)).expectedVersion).toBe(5);
  });

  it("shows another failure as an alert and keeps the form", async () => {
    stubPut(
      Response.json(
        { error: { code: "catalog.read_only", message: "The service catalog cannot be written." } },
        { status: 409 },
      ),
    );
    const { onSaved } = renderForm(shopEntry);
    await userEvent.click(await screen.findByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toContain("cannot be written");
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("adds and removes document rows, dropping empty ones on save", async () => {
    const fetchMock = stubPut(Response.json(saved));
    renderForm(shopEntry);
    await userEvent.click(await screen.findByRole("button", { name: "Remove document 1" }));
    await userEvent.click(screen.getByRole("button", { name: "Add a document" }));
    expect(screen.getAllByLabelText(/Document title/)).toHaveLength(2);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(sent(fetchMock).body.docs).toEqual([{ title: "Design note", ref: "akashic:note-1" }]);
  });

  it("cancels without writing", async () => {
    const fetchMock = stubPut(Response.json(saved));
    const { onCancel } = renderForm(shopEntry);
    await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("Add a service", () => {
  it("creates with expectedVersion null, and reports a name that is taken", async () => {
    const fetchMock = stubPut(
      Response.json(
        {
          error: {
            code: "catalog.conflict",
            message: "That name is taken.",
            details: { current: shopEntry },
          },
        },
        { status: 409 },
      ),
    );
    renderForm(null);
    await userEvent.type(await screen.findByLabelText("Name"), "shop");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("A service named shop already exists");
    expect(sent(fetchMock).body.expectedVersion).toBeNull();
    expect(sent(fetchMock).url).toBe("/api/services/shop");
  });

  it("the page is headed Add a service, and a bad name is refused before any write", async () => {
    const fetchMock = stubPut(Response.json(saved));
    const router = createMemoryRouter(
      [
        {
          id: "root",
          path: "/",
          loader: () => ({ csrf: "tok-1" }),
          children: [
            {
              path: "estate/services/new",
              element: <Page loaderData={{ ok: true }} />,
            },
          ],
        },
      ],
      { initialEntries: ["/estate/services/new"] },
    );
    render(<RouterProvider router={router} />);
    await screen.findByRole("heading", { name: "Add a service", level: 1 });
    await userEvent.type(screen.getByLabelText("Name"), "Bad Name");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Use lower-case letters/)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("Depends on rows (spec 055)", () => {
  it("adds a row and sends it as dependsOn", async () => {
    const fetchMock = stubPut(Response.json(saved));
    renderForm(shopEntry);
    await userEvent.click(await screen.findByRole("button", { name: "Add a dependency" }));
    await userEvent.type(screen.getByLabelText("Depends on service 1"), "db");
    await userEvent.type(screen.getByLabelText("Depends on label 1"), "reads");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(sent(fetchMock).body.dependsOn).toEqual([{ service: "db", label: "reads" }]);
  });

  it("keeps a service that is not in the catalog", async () => {
    const fetchMock = stubPut(Response.json(saved));
    renderForm(shopEntry);
    await userEvent.click(await screen.findByRole("button", { name: "Add a dependency" }));
    await userEvent.type(screen.getByLabelText("Depends on service 1"), "not-yet");
    await userEvent.type(screen.getByLabelText("Depends on label 1"), "calls");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(sent(fetchMock).body.dependsOn).toEqual([{ service: "not-yet", label: "calls" }]);
  });

  it("refuses a service that would depend on itself, and sends nothing", async () => {
    const fetchMock = stubPut(Response.json(saved));
    renderForm(shopEntry);
    await userEvent.click(await screen.findByRole("button", { name: "Add a dependency" }));
    await userEvent.type(screen.getByLabelText("Depends on service 1"), "shop");
    await userEvent.type(screen.getByLabelText("Depends on label 1"), "reads");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("A service cannot depend on itself.")).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses a row with only one half, and skips an empty row", async () => {
    const fetchMock = stubPut(Response.json(saved));
    renderForm(shopEntry);
    await userEvent.click(await screen.findByRole("button", { name: "Add a dependency" }));
    await userEvent.type(screen.getByLabelText("Depends on service 1"), "db");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/needs a service and a label/)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Remove dependency 1" }));
    expect(screen.queryByLabelText("Depends on service 1")).toBeNull();
  });

  it("starts from the entry's links", async () => {
    renderForm({ ...shopEntry, dependsOn: [{ service: "db", label: "reads" }] });
    expect(((await screen.findByLabelText("Depends on service 1")) as HTMLInputElement).value).toBe(
      "db",
    );
    expect((screen.getByLabelText("Depends on label 1") as HTMLInputElement).value).toBe("reads");
  });
});
