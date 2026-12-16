// End-to-end check of specs/064-host-access-settings (D7), against the demo stack with
// IP_HYGIENE=fake: the Host access section is shown read-only, with a note, and lists no hosts
// (the demo's hosts are fakes, not host access records), so there are no edit actions.
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// CI only; not run locally.
import { expect, test } from "@playwright/test";

test.describe("host access settings", () => {
  test("the demo shows Host access read-only with a note", async ({ page }) => {
    await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent("/settings?open=host-access")}`);
    await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
    const section = page.getByTestId("host-access");
    await expect(section.getByRole("heading", { name: "Host access" })).toBeVisible();
    await expect(section.getByText("Host access is read-only in demo mode")).toBeVisible();
    await expect(section.getByRole("button", { name: "Add host" })).toHaveCount(0);
    await expect(section.getByRole("button", { name: "Test all" })).toHaveCount(0);
    await expect(section.getByRole("button", { name: "Test", exact: true })).toHaveCount(0);
    // The rows appear only when hosts are listed; the demo lists none.
    await expect(section.getByRole("list", { name: "Hosts" })).toHaveCount(0);
  });
});
