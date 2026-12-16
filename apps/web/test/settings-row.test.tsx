// Spec 164 T001 (D1): the one-line row, its marks, and the Details dialog.
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  DetailList,
  RowDialog,
  SettingsRow,
  SettingsRows,
} from "../app/components/settings/settings-row";

afterEach(cleanup);

describe("SettingsRow", () => {
  it("shows the name, the state in words and its actions on one line", () => {
    render(
      <SettingsRows label="Things">
        <SettingsRow
          name="vm:9001"
          mono
          state="Not tested yet."
          actions={<button type="button">Edit</button>}
        />
      </SettingsRows>,
    );
    const row = within(screen.getByRole("list", { name: "Things" })).getAllByRole("listitem")[0];
    expect(row?.textContent).toContain("vm:9001");
    expect(row?.textContent).toContain("Not tested yet.");
    expect(within(row as HTMLElement).getByRole("button", { name: "Edit" })).toBeTruthy();
    expect(row?.querySelector("[data-slot=row-mark]")).toBeNull();
  });

  it("marks a pass or a fail with text and an icon, never colour alone", () => {
    render(
      <ul>
        <SettingsRow name="a" mark="pass" />
        <SettingsRow name="b" mark="fail" markText="1 of 4 fails" />
      </ul>,
    );
    const marks = document.querySelectorAll("[data-slot=row-mark]");
    expect(marks).toHaveLength(2);
    expect(marks[0]?.textContent).toBe("Passes");
    expect(marks[1]?.textContent).toBe("1 of 4 fails");
    for (const m of marks) expect(m.querySelector("svg")).toBeTruthy();
  });
});

describe("RowDialog", () => {
  it("shows the moved fields in a definition list", () => {
    render(
      <RowDialog open onClose={() => undefined} title="Details of x">
        <DetailList items={[["Kind", "ssh"]]} />
      </RowDialog>,
    );
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Kind")).toBeTruthy();
    expect(within(dialog).getByText("ssh")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Close" })).toBeTruthy();
  });
});
