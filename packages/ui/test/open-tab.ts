import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/** Selects a tab of the plan page by its name, as a person would. */
export async function openTab(name: string | RegExp): Promise<void> {
  await userEvent.click(screen.getByRole("tab", { name }));
}
