import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";

async function join(browser: Browser, name: string, url = "/") {
  const context = await browser.newContext({
    httpCredentials: { username: "e2e", password: "pw" },
  });
  const page = await context.newPage();
  await page.goto(url);
  await page.getByLabel("Display name").fill(name);
  await page.getByRole("button", { name: "Continue" }).click();
  return page;
}

const addCard = async (page: Page, column: number, text: string) => {
  const col = page.locator(".column").nth(column);
  await col.getByLabel("New card").fill(text);
  await col.getByRole("button", { name: "Add", exact: true }).click();
};

async function drag(page: Page, from: Locator, to: Locator) {
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2 + 10, { steps: 3 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 10 });
  await page.mouse.up();
  // dnd-kit swallows clicks for 50 ms after a drag ends (to suppress the click that follows a
  // drop). A test can click faster than any user, so let that window pass.
  await page.waitForTimeout(100);
}

test("retro flow with several participants", async ({ browser }) => {
  const owner = await join(browser, "Olga");
  await owner.getByRole("button", { name: "New board" }).click();
  await owner.getByRole("button", { name: "Create board" }).click();
  await owner.waitForURL(/\/boards\//);
  const boardUrl = owner.url();

  const alice = await join(browser, "Alice", boardUrl);
  const bob = await join(browser, "Bob", boardUrl);
  await expect(owner.getByText("Online (3)")).toBeVisible();

  // Write: others' cards are blurred and their text is not in the DOM.
  await addCard(alice, 0, "Alice: deploys are slow");
  await addCard(alice, 0, "Alice: flaky tests");
  await addCard(bob, 1, "Bob: stop long meetings");
  await expect(alice.getByText("Alice: deploys are slow")).toBeVisible();
  await expect(bob.getByRole("img", { name: "Hidden card" })).toHaveCount(2);
  await expect(bob.getByText("Alice: deploys are slow")).toHaveCount(0);
  await expect(owner.getByRole("img", { name: "Hidden card" })).toHaveCount(3);

  // Only the owner can switch phases.
  await expect(alice.getByRole("button", { name: "Group" })).toBeDisabled();

  // Group: owner sees everything and groups two cards; everyone sees the group.
  await owner.getByRole("button", { name: "Group", exact: true }).click();
  await expect(owner.getByText("Alice: flaky tests")).toBeVisible();
  await drag(
    owner,
    owner.locator(".card", { hasText: "Alice: flaky tests" }),
    owner.locator(".card", { hasText: "Alice: deploys are slow" }),
  );
  await expect(owner.locator(".group .card")).toHaveCount(2);
  await expect(bob.getByText("Alice: flaky tests")).toBeVisible(); // revealed by grouping
  await expect(bob.locator(".group .card")).toHaveCount(2);

  // Discuss: a single topic for everyone, in the owner's order.
  await owner.getByRole("button", { name: "Discuss", exact: true }).click();
  await expect(bob.getByText("Topic 1 of 2")).toBeVisible();
  await expect(bob.locator(".card")).toHaveCount(2);
  await expect(bob.getByText("Bob: stop long meetings")).toHaveCount(0);
  await expect(bob.getByRole("button", { name: "Next →" })).toHaveCount(0);

  // Issue creation (GitHub faked): anyone can create one for the current topic.
  await bob.getByRole("button", { name: "Create issue" }).click();
  await bob.getByLabel(/Additional description/).fill("Needs an owner");
  await bob.getByRole("button", { name: "Create issue" }).last().click();
  await expect(owner.getByRole("link", { name: /#1 / })).toBeVisible();
  const issues = (await (await fetch("http://localhost:4010/__issues")).json()) as {
    title: string;
    body: string;
    labels: string[];
  }[];
  expect(issues).toHaveLength(1);
  expect(issues[0]!.labels).toEqual(["retro"]);
  expect(issues[0]!.body).toContain("Needs an owner");
  expect(issues[0]!.body).toContain("/boards/");
  expect(issues[0]!.body).toContain("?topic=");

  // Timer advances and the owner moves on with the keyboard.
  await owner.waitForTimeout(1500);
  await expect(owner.locator(".timer")).not.toHaveText("0:00");
  await owner.keyboard.press("ArrowRight");
  await expect(bob.getByText("Topic 2 of 2")).toBeVisible();
  await expect(bob.getByText("Bob: stop long meetings")).toBeVisible();
  await expect(bob.getByText("discussed")).toHaveCount(0);

  // Done: the full board for everyone, with the issue visible on its card.
  await owner.getByRole("button", { name: "Done", exact: true }).click();
  await expect(bob.locator(".card-text", { hasText: "Alice: deploys are slow" })).toBeVisible();
  await expect(bob.locator(".card-text", { hasText: "Bob: stop long meetings" })).toBeVisible();
  await expect(bob.getByRole("link", { name: /#1 / })).toBeVisible();

  // The board is listed and survives a reload.
  await owner.goto("/");
  await expect(owner.getByRole("link", { name: /Retro/ })).toBeVisible();

  for (const p of [owner, alice, bob]) await p.context().close();
});

test("crazy ideas are shared and available on read-only retros", async ({ browser }) => {
  const ada = await join(browser, "Ada crazy");
  const ideaText = "Try a no-meeting retro";
  await ada.getByLabel("Add a crazy idea").fill(ideaText);
  await ada.getByRole("button", { name: "Add idea" }).click();
  const idea = ada.locator(".crazy-card", { hasText: ideaText });
  await expect(idea).toBeVisible();
  await idea.getByRole("button", { name: "Select for next retro" }).click();
  await expect(idea).toHaveClass(/selected/);
  await idea.getByLabel("Status").selectOption("in work");
  await expect(idea.getByLabel("Status")).toHaveValue("in work");

  const grace = await join(browser, "Grace crazy");
  const shared = grace.locator(".crazy-card", { hasText: ideaText });
  await expect(shared).toBeVisible();
  await expect(shared).toHaveClass(/selected/);

  await ada.getByRole("button", { name: "New board" }).click();
  await ada.getByRole("button", { name: "Create board" }).click();
  await ada.waitForURL(/\/boards\//);
  await expect(ada.getByRole("heading", { name: "Crazy idea of the month" })).toBeVisible();
  await expect(ada.locator(".crazy-card", { hasText: ideaText })).toBeVisible();

  ada.on("dialog", (dialog) => void dialog.accept());
  await ada.getByRole("button", { name: "Set read-only" }).click();
  await expect(ada.getByText("This board is read-only.")).toBeVisible();
  const readOnlyIdeaText = "Try something on a read-only board";
  await ada.getByLabel("Add a crazy idea").fill(readOnlyIdeaText);
  await ada.getByRole("button", { name: "Add idea" }).click();
  const readOnlyIdea = ada.locator(".crazy-card", { hasText: readOnlyIdeaText });
  await expect(readOnlyIdea).toBeVisible();
  await readOnlyIdea.getByRole("button", { name: "Select for next retro" }).click();
  await expect(readOnlyIdea).toHaveClass(/selected/);

  await readOnlyIdea.getByRole("button", { name: "Archive" }).click();
  await ada.locator(".crazy-archived summary").click();
  const archived = ada.locator(".crazy-card.archived", { hasText: readOnlyIdeaText });
  await expect(archived).toBeVisible();
  await archived.getByRole("button", { name: "Restore" }).click();
  await expect(ada.locator(".crazy-card.archived")).toHaveCount(0);

  for (const page of [ada, grace]) await page.context().close();
});

test("crazy idea changes appear live on open landing and board pages", async ({ browser }) => {
  const ada = await join(browser, "Ada live");
  const grace = await join(browser, "Grace live");
  await ada.getByRole("button", { name: "New board" }).click();
  await ada.getByRole("button", { name: "Create board" }).click();
  await ada.waitForURL(/\/boards\//);

  // Both pages are already open before anything changes: Ada on a board, Grace on the landing page.
  const text = "Try a live retro";
  await ada.getByLabel("Add a crazy idea").fill(text);
  await ada.getByRole("button", { name: "Add idea" }).click();
  const onBoard = ada.locator(".crazy-card", { hasText: text });
  const onLanding = grace.locator(".crazy-card", { hasText: text });
  await expect(onLanding).toBeVisible();

  await onLanding.getByRole("button", { name: "Select for next retro" }).click();
  await expect(onBoard).toHaveClass(/selected/);

  // Grace starts editing, then Ada saves an outcome: neither edit may overwrite the other.
  await onLanding.getByRole("button", { name: "Edit" }).click();
  await onLanding.getByLabel("Notes").fill("Grace's notes");
  await onBoard.getByRole("button", { name: "Edit" }).click();
  await onBoard.getByLabel("Outcome").fill("Ada's outcome");
  await onBoard.getByRole("button", { name: "Save changes" }).click();
  await expect(onLanding.getByLabel("Outcome")).toHaveValue("Ada's outcome");
  await onLanding.getByRole("button", { name: "Save changes" }).click();
  await expect(onBoard).toContainText("Grace's notes");
  await expect(onBoard).toContainText("Ada's outcome");

  // The same field edited by both is reported instead of overwritten.
  await onLanding.getByRole("button", { name: "Edit" }).click();
  await onLanding.getByLabel("Notes").fill("Grace again");
  await onBoard.getByRole("button", { name: "Edit" }).click();
  await onBoard.getByLabel("Notes").fill("Ada was first");
  await onBoard.getByRole("button", { name: "Save changes" }).click();
  await expect(onLanding).toContainText("Changed by someone else");
  await onLanding.getByRole("button", { name: "Keep mine" }).click();
  await onLanding.getByRole("button", { name: "Save changes" }).click();
  await expect(onBoard).toContainText("Grace again");

  await ada.getByLabel("Add a crazy idea").fill("Emoji 🚀");
  await expect(ada.getByRole("button", { name: "Add idea" })).toBeDisabled();

  for (const page of [ada, grace]) await page.context().close();
});

test("discuss shows either the current topic or the crazy ideas", async ({ browser }) => {
  const ada = await join(browser, "Ada discuss");
  await ada.getByRole("button", { name: "New board" }).click();
  await ada.getByRole("button", { name: "Create board" }).click();
  await ada.waitForURL(/\/boards\//);
  await ada.getByRole("button", { name: "Discuss", exact: true }).click();

  const input = ada.getByLabel("Add a crazy idea");
  const list = ada.locator(".crazy-lists");
  await expect(ada.locator(".discuss")).toBeVisible();
  await expect(list).toBeHidden();
  await input.fill("Discuss in the garden");
  await ada.getByRole("button", { name: "Add idea" }).click();
  await expect(input).toHaveValue("");

  await ada.getByRole("button", { name: "Crazy ideas", exact: true }).click();
  await expect(ada.locator(".discuss")).toHaveCount(0);
  await expect(input).toBeVisible();
  const idea = list.locator(".crazy-card", { hasText: "Discuss in the garden" });
  await expect(idea).toBeVisible();
  await idea.getByLabel("Status").selectOption("done");
  await expect(list.locator(".crazy-card").last()).toContainText("Discuss in the garden");
  await expect(idea).toHaveClass(/done/);

  await ada.getByRole("button", { name: "Current topic" }).click();
  await expect(ada.locator(".discuss")).toBeVisible();
  await expect(list).toBeHidden();
  await ada.context().close();
});

test("owner offline: temporary owner, then the owner returns and declines", async ({ browser }) => {
  const owner = await join(browser, "Olga");
  await owner.getByRole("button", { name: "New board" }).click();
  await owner.getByRole("button", { name: "Create board" }).click();
  await owner.waitForURL(/\/boards\//);
  const boardUrl = owner.url();
  await owner.goto("/"); // owner goes offline

  const alice = await join(browser, "Alice", boardUrl);
  const bob = await join(browser, "Bob", boardUrl);
  await alice.getByRole("button", { name: "Group", exact: true }).click();
  await expect(alice.getByText("You are the temporary owner")).toBeVisible();
  await expect(bob.getByRole("button", { name: "Discuss", exact: true })).toBeDisabled();

  await owner.goto(boardUrl);
  await expect(owner.getByText(/took over this board/)).toBeVisible();
  await owner.getByRole("button", { name: "Decline" }).click();
  await expect(owner.getByRole("button", { name: "Discuss", exact: true })).toBeDisabled();
  await expect(alice.getByRole("button", { name: "Discuss", exact: true })).toBeEnabled();

  for (const p of [owner, alice, bob]) await p.context().close();
});

test("the upper edge of the crazy ideas can be moved and is remembered", async ({ browser }) => {
  const page = await join(browser, "Edda");
  await page.getByRole("button", { name: "New board" }).click();
  await page.getByRole("button", { name: "Create board" }).click();
  await page.waitForURL(/\/boards\//);
  await page.setViewportSize({ width: 1200, height: 1000 });

  const handle = page.getByRole("separator", { name: "Position of the crazy ideas" });
  const edge = async () => (await page.locator(".crazy-ideas").boundingBox())!.y;
  const dragTo = async (y: number) => {
    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, y, { steps: 10 });
    await page.mouse.up();
  };
  const stored = () => page.evaluate(() => localStorage.getItem("retroboard.crazyIdeasTop"));
  const initial = await edge();

  await dragTo(600);
  await expect.poll(async () => Math.abs((await edge()) - 600)).toBeLessThan(12);
  expect(Number(await stored())).toBeCloseTo((await edge()) / 10, 0);

  await page.reload();
  await expect.poll(async () => Math.abs((await edge()) - 600)).toBeLessThan(12);

  // To the top: the board is hidden and only the crazy ideas remain.
  await dragTo(0);
  expect((await page.locator(".board-body").boundingBox())!.height).toBeLessThan(2);
  expect(await edge()).toBeLessThan(150);
  expect(Number(await stored())).toBeCloseTo((await edge()) / 10, 0);

  await handle.dblclick();
  expect(await stored()).toBeNull();
  await expect.poll(edge).toBe(initial);
});
