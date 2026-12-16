// Renders one Settings section the way the page does: inside the shell, which gives it its row,
// opened by `?open=<id>`. Resolves once the section has reported its state (the row no longer says
// "Loading…"), so a test can read the body straight away.
import { render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { expect } from "vitest";
import { SettingsShell } from "../app/components/settings/settings-shell";
import type { SettingsSectionId } from "../app/lib/settings-sections";

export function sectionInShell(id: SettingsSectionId, ui: ReactNode) {
  return <SettingsShell bodies={{ [id]: ui }} />;
}

export async function renderSection(
  id: SettingsSectionId,
  ui: ReactNode,
  options: { wait?: boolean } = {},
) {
  const out = render(
    <MemoryRouter initialEntries={[`/settings?open=${id}`]}>{sectionInShell(id, ui)}</MemoryRouter>,
  );
  if (options.wait !== false) {
    await waitFor(() => expect(screen.queryByText("Loading…")).toBeNull());
  }
  return out;
}
