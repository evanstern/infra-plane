// Spec 156: a tab under an entity page's More menu opens from the menu. The menu opens once the page
// has hydrated, so the click is retried until the menu shows.
import { expect, type Page } from "@playwright/test";

export async function clickMoreTab(page: Page, name: string): Promise<void> {
  const more = page.getByRole("navigation", { name: "Tabs", exact: true }).getByRole("button", {
    name: /^More/,
  });
  const item = page.getByRole("menuitem", { name, exact: true });
  await expect(async () => {
    await more.click();
    await expect(item).toBeVisible({ timeout: 2_000 });
  }).toPass();
  await item.click();
}
