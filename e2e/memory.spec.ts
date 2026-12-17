// End-to-end walk of the memory wiki on the built image (spec 179, TASK-217), against the demo stack:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The demo runs IP_MEMORY=git over a named volume, so this walk proves the published image holds the
// git program and the node user can write the directory: the app started, a note is filed as pending,
// accepted after its confirmation, and listed under Accepted.
import { expect, type Page, test } from "@playwright/test";

async function signIn(page: Page): Promise<void> {
  await page.goto("/auth/sign-in?returnTo=/memory");
  await expect(page.getByRole("heading", { name: "Memory", level: 1 })).toBeVisible();
}

test.describe("memory wiki", () => {
  test("a filed note is accepted and shows under Accepted", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page);
    await expect(page.getByText("Memory is off")).toHaveCount(0);

    const title = `e2e memory note ${crypto.randomUUID()}`;
    const form = page.getByRole("form", { name: "Add a note" });
    await form.getByLabel("Title").fill(title);
    await form
      .getByLabel("Note", { exact: true })
      .fill("Placeholder demo-web restart order: the cache first, then the gateway.");
    await form.getByRole("button", { name: "File note" }).click();

    const note = page.getByRole("article", { name: title });
    await expect(note).toBeVisible();
    await note.getByRole("button", { name: "Accept", exact: true }).click();
    const confirm = note.getByRole("group", { name: "Confirm accept" });
    await expect(confirm).toContainText("Accepting adds exactly this note to memory");
    await confirm.getByRole("button", { name: "Confirm accept" }).click();
    // The accepted note leaves the Pending tab, so the walk goes to Accepted next.
    await expect(page.getByRole("article", { name: title })).toHaveCount(0);

    await page.getByRole("tab", { name: /^Accepted \(\d+\)$/ }).click();
    await expect(page.getByRole("article", { name: title })).toBeVisible();
  });
});
