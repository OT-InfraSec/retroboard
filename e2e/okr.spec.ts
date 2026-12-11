import { expect, test, type Browser, type Page } from "@playwright/test";

/** A fresh browser session on the OKR pages; no display name is ever asked for. */
async function open(browser: Browser, url = "/okr") {
  const context = await browser.newContext({
    httpCredentials: { username: "e2e", password: "pw" },
  });
  const page = await context.newPage();
  await page.goto(url);
  return page;
}

const dialog = (page: Page) => page.locator("dialog[open]");

async function addPerson(page: Page, name: string, role = "") {
  await page
    .getByRole("button", { name: /^Add (first )?person$/ })
    .first()
    .click();
  await dialog(page).getByLabel("Name", { exact: true }).fill(name);
  if (role) await dialog(page).getByLabel("Role").fill(role);
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(dialog(page)).toHaveCount(0);
}

test("OKR flow: people, objective, live check-in, conflicts, plan start, deletes", async ({
  browser,
}) => {
  const a = await open(browser);
  // No display-name prompt on OKR pages.
  await expect(a.getByRole("heading", { name: "Goals & Progress" })).toBeVisible();
  await expect(a.getByLabel("Display name")).toHaveCount(0);

  // Adding an objective needs a team first.
  await expect(a.getByRole("heading", { name: "No objectives yet" })).toBeVisible();
  await a.getByRole("link", { name: "Set up the team first" }).click();
  await expect(a).toHaveURL(/\/okr\/team/);
  await addPerson(a, "Ada", "engineering");
  await expect(a.getByRole("link", { name: /Ada/ })).toBeVisible();

  // Create an objective with an increasing and a decreasing KR plus an interim target.
  await a.getByRole("link", { name: "Overview" }).click();
  await a.getByRole("button", { name: "Add first objective" }).click();
  const d = dialog(a);
  await d.getByLabel("Code").fill("O1");
  await d.getByLabel("Objective", { exact: true }).fill("Grow the pilot");
  await d.getByLabel("Area").fill("Pilot");
  await d.getByLabel("Key Result", { exact: true }).fill("Signups");
  await d.getByLabel("Owner").selectOption({ label: "Ada" });
  await d.getByLabel("Target value").fill("10");
  await d.getByRole("button", { name: "Add interim target" }).click();
  await d.getByLabel("Interim target value").fill("4");
  await d.getByRole("button", { name: "Add key result" }).click();
  const second = d.locator(".kr-row").nth(1);
  await second.getByLabel("Key Result", { exact: true }).fill("Churn");
  await second.getByLabel("Start value").fill("100");
  await second.getByLabel("Target value").fill("50");
  await second.getByLabel("Unit").fill("%");
  await d.getByRole("button", { name: "Save" }).click();
  await expect(dialog(a)).toHaveCount(0);
  const card = a.locator("article.obj");
  await expect(card.getByRole("heading", { name: "Grow the pilot" })).toBeVisible();
  await expect(card.getByText("No check-in yet.")).toBeVisible();

  // A second browser sees it live and can open the editor.
  const b = await open(browser);
  await expect(b.getByRole("heading", { name: "Grow the pilot" })).toBeVisible();

  // Check-in without a display name: the dialog asks for one (and nothing else does).
  await b.getByRole("button", { name: "Check-in" }).click();
  const c = dialog(b);
  await c.getByLabel("Signups").fill("5");
  await c.getByLabel("Critical").check();
  await c.getByLabel("Comment").fill("Behind plan");
  await c.getByRole("button", { name: "Save" }).click();
  // The browser blocks the submit until a name is given.
  await expect(c.getByLabel("Your name")).toHaveJSProperty("validity.valueMissing", true);
  await expect(c).toBeVisible();
  await c.getByLabel("Your name").fill("Bea");
  await c.getByRole("button", { name: "Save" }).click();
  await expect(dialog(b)).toHaveCount(0);

  // Both browsers show the new state: progress, traffic light and the check-in comment.
  for (const page of [a, b]) {
    const o = page.locator("article.obj");
    await expect(o.getByText("Critical")).toBeVisible();
    await expect(o.getByText(/Behind plan/)).toBeVisible();
    await expect(o.locator(".kr-top").first()).toContainText("5 / 10");
  }

  // Check-ins record the author and do not conflict with an open editor.
  await a.getByRole("button", { name: "Edit" }).click();
  await b.getByRole("button", { name: "Check-in" }).click();
  await dialog(b).getByLabel("Signups").fill("6");
  await dialog(b).getByRole("button", { name: "Save" }).click();
  await expect(dialog(b)).toHaveCount(0);
  await dialog(a).getByLabel("Objective", { exact: true }).fill("Grow the pilot!");
  await dialog(a).getByRole("button", { name: "Save" }).click();
  await expect(dialog(a)).toHaveCount(0);
  await expect(
    a.locator("article.obj").getByRole("heading", { name: "Grow the pilot!" }),
  ).toBeVisible();
  await b.getByText("All check-ins (2)").click();
  await expect(b.locator(".hist")).toContainText("Bea");

  // Two editors on one objective: the second save is rejected.
  await a.getByRole("button", { name: "Edit" }).click();
  await b.getByRole("button", { name: "Edit" }).click();
  await dialog(a).getByLabel("Area").fill("Pilot A");
  await dialog(a).getByRole("button", { name: "Save" }).click();
  await expect(dialog(a)).toHaveCount(0);
  await dialog(b).getByLabel("Area").fill("Pilot B");
  await dialog(b).getByRole("button", { name: "Save" }).click();
  await expect(dialog(b).getByRole("alert")).toContainText("This objective changed");
  await dialog(b).getByRole("button", { name: "Cancel" }).click();

  // Period lives in the URL.
  await a.getByLabel("Period").selectOption("all");
  await expect(a).toHaveURL(/period=all/);

  // Roadmap shows the objective; plan start change warns about KRs outside the plan.
  await a.getByRole("link", { name: "Roadmap" }).click();
  await expect(a.getByRole("button", { name: /O1 Grow the pilot!/ })).toBeVisible();
  await a.getByRole("button", { name: "Planning start" }).click();
  await dialog(a).getByLabel("Year").fill("2030");
  await expect(dialog(a).getByRole("status")).toContainText("2 key results fall outside");
  await dialog(a).getByRole("button", { name: "Cancel" }).click();

  // Deleting a person keeps the key result, now without an owner.
  await a.getByRole("link", { name: "Team" }).click();
  await a.getByRole("link", { name: /Ada/ }).click();
  await a.getByRole("button", { name: "Edit person" }).click();
  await dialog(a).getByRole("button", { name: "Delete person" }).click();
  await expect(dialog(a)).toContainText("1 key result will lose their owner");
  await dialog(a).getByRole("button", { name: "Delete person" }).click();
  await expect(a).toHaveURL(/\/okr\/team(\?|$)/);
  await a.getByRole("link", { name: "Overview" }).click();
  await expect(a.getByText("No owner")).toHaveCount(2);

  // Deleting the objective removes it everywhere.
  await a.getByRole("button", { name: "Delete" }).click();
  await dialog(a).getByRole("button", { name: "Delete objective" }).click();
  await expect(a.getByRole("heading", { name: "No objectives yet" })).toBeVisible();
  await expect(b.getByRole("heading", { name: "No objectives yet" })).toBeVisible();
});

test("OKR pages load the font locally and make no external requests", async ({ browser }) => {
  const context = await browser.newContext({
    httpCredentials: { username: "e2e", password: "pw" },
  });
  const page = await context.newPage();
  const external: string[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (!["localhost", "127.0.0.1"].includes(u.hostname) && u.protocol.startsWith("http"))
      external.push(r.url());
  });
  await page.goto("/okr");
  await expect(page.getByRole("heading", { name: "Goals & Progress" })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  expect(external).toEqual([]);
});
