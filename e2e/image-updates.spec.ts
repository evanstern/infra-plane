// End-to-end walk of specs/075-image-updates/quickstart.md sections 1 to 3, against the demo stack
// (IP_IMAGE_UPDATES=fake, IP_DESIRED_STATE=fake, IP_LLM_KIND=fake, IP_FAKE_SOURCE=true):
//   docker compose -f deploy/compose.demo.yaml up -d --build --wait
// The fake source reports one major update with no pull request (shop/web 4.2.0 to 5.0.0), one
// minor update that a bot's pull request already carries (caddy 2.7 to 2.8) and one patch update
// (shop/worker 4.2.0 to 4.2.1); the demo model summarises the release notes. "Open bump PR" opens a
// draft pull request on the fake forge. Nothing contacts a registry, a forge or a real model. The
// walk changes the demo (a bump pull request is opened), so it runs once per fresh stack.
import { expect, type Page, test } from "@playwright/test";

// Unique per run: a retry or a second run against the same server must not find two rows.
const TITLE = `E2E image updates ${Date.now().toString(36)}`;
const MAJOR_ID = "registry.example.internal/shop/web@5.0.0";
const MINOR_ID = "registry.example.internal/mirror/caddy@2.8";
const PATCH_ID = "registry.example.internal/shop/worker@4.2.1";
const itemHref = (id: string) => `/inbox/${encodeURIComponent(`image.update:${id}`)}`;
const itemLink = (page: Page, id: string) => page.locator(`a[href="${itemHref(id)}"]`);

async function signIn(page: Page, returnTo: string): Promise<void> {
  await page.goto(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await expect(page.getByRole("main")).toBeVisible();
}

const rowOf = (page: Page) =>
  page
    .getByRole("list", { name: "Schedules" })
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: TITLE }) });

/** How many reads the server holds (the API the Updates page reads). */
const readCount = async (page: Page): Promise<number> => {
  const res = await page.request.get("/api/image-update-checks?limit=50");
  return ((await res.json()) as { checks: unknown[] }).checks.length;
};

test.describe
  .serial("image updates walk", () => {
    test("quickstart 1: an Image updates schedule runs and the Inbox shows a major, a minor and a patch update", async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await signIn(page, "/agents#schedules");
      await page.getByRole("button", { name: "New schedule" }).click();
      const form = page.getByRole("form", { name: "New schedule" });
      await form.getByLabel("Title").fill(TITLE);
      await form.getByLabel("Job").selectOption("image-updates.read");
      await form.getByLabel("Every", { exact: true }).fill("1");
      await form.getByLabel("Unit").selectOption("days");
      await form.getByRole("button", { name: "Create schedule" }).click();
      await expect(rowOf(page)).toBeVisible();

      const before = await readCount(page);
      await rowOf(page)
        .getByRole("button", { name: /^Run now/ })
        .click();
      await expect.poll(() => readCount(page), { timeout: 60_000 }).toBe(before + 1);

      await signIn(page, "/inbox");
      await expect(page.getByRole("heading", { name: "Inbox", level: 1 })).toBeVisible();
      for (const id of [MAJOR_ID, MINOR_ID, PATCH_ID]) {
        await expect(itemLink(page, id)).toBeVisible();
      }
      await expect(itemLink(page, MAJOR_ID)).toContainText("4.2.0 → 5.0.0");
      await expect(itemLink(page, MINOR_ID)).toContainText("2.7 → 2.8");
      await expect(itemLink(page, PATCH_ID)).toContainText("4.2.0 → 4.2.1");
    });

    test("quickstart 2: the major item shows the model's summary and its notes link; Open bump PR shows the diff, and a confirm opens a draft pull request", async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await signIn(page, "/inbox");
      await itemLink(page, MAJOR_ID).click();
      const detail = page.getByRole("article", {
        name: /shop\/web 4\.2\.0 → 5\.0\.0/,
      });
      await expect(detail).toBeVisible();
      const body = detail.locator('[data-slot="image-update-body"]');
      await expect(body).toContainText("4.2.0 → 5.0.0");
      await expect(body).toContainText("major");
      await expect(body).toContainText("docker-example-01/shop");
      await expect(body.getByText("Summary by the model (fake)")).toBeVisible();
      await expect(body).toContainText("Breaking: the /v1 API is removed");
      await expect(body.getByRole("link", { name: "Release notes" })).toHaveAttribute(
        "href",
        "https://notes.example.internal/shop/web/releases/5.0.0",
      );

      // The item's action opens the Updates page at the update; the confirm card sits there.
      await detail.getByRole("link", { name: "Open bump PR" }).click();
      await page.waitForURL(/\/updates\?update=/);
      const card = page.getByRole("article", {
        name: "registry.example.internal/shop/web 4.2.0 to 5.0.0",
      });
      await expect(card).toHaveAttribute("aria-current", "true");
      await card.getByRole("button", { name: "Open bump PR" }).click();
      const diff = card.locator('[data-slot="confirmation-diff"]');
      await expect(diff).toContainText("shop/web:4.2.0");
      await expect(diff).toContainText("shop/web:5.0.0");
      // Nothing is written until the operator confirms.
      expect(await page.request.get("/api/image-updates").then((r) => r.json())).toMatchObject({
        findings: expect.arrayContaining([
          expect.objectContaining({ id: MAJOR_ID, proposal: null }),
        ]),
      });
      await card.getByRole("button", { name: "Confirm" }).click();
      await expect(card.getByRole("link", { name: "Review pull request" })).toBeVisible({
        timeout: 30_000,
      });
      // The demo forge is shared with other specs, so the number is whatever it hands out next.
      const prHref = await card
        .getByRole("link", { name: "Review pull request" })
        .getAttribute("href");
      expect(prHref).toMatch(/^https:\/\/forge\.example\.internal\/example\/infra\/pull\/\d+$/);
      const prNumber = (prHref ?? "").split("/").pop();
      await expect(card.getByRole("button", { name: "Open bump PR" })).toHaveCount(0);

      // The item's next action is now Review pull request, and the Timeline records the pull request.
      await signIn(page, itemHref(MAJOR_ID));
      await expect(
        page
          .getByRole("article", { name: /shop\/web 4\.2\.0 → 5\.0\.0/ })
          .getByRole("link", { name: "Review pull request" })
          .first(),
      ).toHaveAttribute("href", prHref ?? "");
      await page.goto("/timeline");
      await expect(
        page.getByText(
          new RegExp(`Bump pull request #${prNumber} opened for .*shop/web 5\\.0\\.0`),
        ),
      ).toBeVisible();
    });

    test("quickstart 3: /updates lists the updates by stack with each source's state and the last read", async ({
      page,
    }) => {
      test.setTimeout(90_000);
      await signIn(page, "/updates");
      await expect(page.getByRole("heading", { name: "Updates", level: 1 })).toBeVisible();
      await expect(page.locator('[data-slot="last-read"]')).toContainText("Last read");
      await expect(page.getByRole("list", { name: "Sources" })).toContainText("demo");
      const shop = page.getByRole("region", { name: "docker-example-01/shop" });
      await expect(shop.getByRole("article")).toHaveCount(2);
      const proxy = page.getByRole("region", { name: "docker-example-01/proxy" });
      await expect(proxy.getByRole("link", { name: "Review pull request" })).toHaveAttribute(
        "href",
        "https://forge.example.internal/owner/repo/pull/12",
      );
      // Filters narrow the list.
      await page.getByLabel("Update type").selectOption("patch");
      await expect(page.getByRole("article")).toHaveCount(1);
      await page.getByLabel("Update type").selectOption("");

      // The stack page lists a known update in "Needs you" (spec 161). The update has its Inbox
      // item (quickstart 1), so the head lists it through that item once, linking to the Inbox
      // where it is acted on, not a second "Image update: " line to /updates.
      await page.goto(`/estate/stacks/${encodeURIComponent("docker-example-01/shop")}`);
      const needs = page.getByRole("region", { name: "Needs you" });
      await expect(needs).toContainText("registry.example.internal/shop/worker");
      await expect(needs.getByRole("link", { name: /^Image update: / })).toHaveCount(0);
      await needs
        .getByRole("link", { name: /^registry\.example\.internal\/shop\/worker 4\.2\.0/ })
        .click();
      await expect(page).toHaveURL((url) => url.pathname === itemHref(PATCH_ID));
    });
  });
