// End-to-end walk of Settings > Models (specs/122-local-model-mode), against the demo stack:
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The demo stack reads deploy/demo/llm.json: a scripted provider on loopback (local-fake) and one
// that looks off the local network (cloud-fake, never called), with the roles split across them.
// See the providers and roles, test a provider, run the judge check, and see Local only refuse while
// a role points at the provider that is not local. CI only.
import { expect, type Page, test } from "@playwright/test";

const WIDE = { width: 1440, height: 900 };

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
}

test.describe("models", () => {
  test("shows providers and roles, tests a provider, runs the judge check, and holds Local only", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(WIDE);
    await signIn(page, "/settings?open=models");

    await expect(page.getByRole("heading", { name: "Models", level: 2 })).toBeVisible();

    // Answer quality is mounted too (hidden) and holds the judge check, so every locator after
    // sign-in is scoped to the Models section, except the judge-check step, which is scoped to
    // Answer quality.
    const models = page.locator("#models");
    const providers = models.getByRole("list", { name: "Model providers", exact: true });
    const local = providers.locator("[data-slot=model-provider][data-provider=local-fake]");
    // Where a provider is (local or not) is in its Edit, not on its row.
    for (const [name, where] of [
      ["local-fake", "On the local network"],
      ["cloud-fake", "Off the local network"],
    ] as const) {
      await providers.getByRole("button", { name: `Edit ${name}` }).click();
      await expect(page.getByRole("dialog")).toContainText(where);
      await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }

    const roles = models.getByRole("list", { name: "Model roles", exact: true });
    await expect(roles.locator("[data-slot=model-role][data-role=draft]")).toBeVisible();

    // The off-LAN report is there (scripted providers never send anything, so it is not listed).
    await expect(
      models.getByRole("heading", { name: "Sends data off the local network" }),
    ).toBeVisible();

    await local.getByRole("button", { name: "Test", exact: true }).click();
    await expect(local).toContainText("Answered", { timeout: 30_000 });

    // The judge check lives in Answer quality, a row in the same Assistant tab: open that row first.
    const answerQuality = page.locator("#answer-quality");
    await answerQuality.getByRole("button", { name: "Answer quality", exact: true }).click();

    // The scripted judge compares words: it accepts the supported cases (TNR over the bar) and is
    // fooled by near-misses (TPR under it), so both rates show and the warning names the TPR.
    await answerQuality.getByRole("button", { name: "Run judge check" }).first().click();
    await expect(answerQuality.locator("[data-slot=judge-check-result]").first()).toContainText(
      "True positive rate",
      { timeout: 60_000 },
    );
    await expect(answerQuality.locator("[data-slot=judge-check-result]").first()).toContainText(
      "true negative rate",
    );
    await expect(answerQuality.locator("[data-slot=judge-warning]").first()).toContainText("TPR");

    // Local only is refused while the draft role points at the provider that is not local.
    await models.getByRole("checkbox", { name: "Local only" }).click();
    await expect(models.locator("[data-slot=local-only-error]")).toBeVisible();
  });
});
