import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { crazyIdeaHash, type CrazyIdea, type CrazyIdeaUpdate } from "@retroboard/domain";
import { crazyIdeasRepo, type CrazyIdeasRepo } from "./crazy-ideas-repo";
import type { Db } from "./db";
import { testDb } from "./testing";

let db: Db;
let repo: CrazyIdeasRepo;
let current: string;

beforeEach(async () => {
  db = await testDb();
  current = "2026-12-01T10:00:00.000Z";
  repo = crazyIdeasRepo(db, { now: () => new Date(current) });
});

afterEach(async () => {
  await db.close();
});

async function create(text = "Try something bold") {
  const result = await repo.create({ ideaText: text, author: "Ada" });
  if (!result.ok) throw new Error(result.error);
  return result.value.id;
}

/** Patches an idea the way a client with an up-to-date view would. */
async function update(id: string, patch: CrazyIdeaUpdate, seen?: CrazyIdea) {
  const original = seen ?? (await repo.list()).find((idea) => idea.id === id)!;
  const fields = Object.keys(patch) as (keyof CrazyIdeaUpdate)[];
  const base = Object.fromEntries(fields.map((f) => [f, crazyIdeaHash(original[f])]));
  return repo.update(id, patch, base);
}

async function addRetro(id: string) {
  await db.query(
    `INSERT INTO boards
       (id, team_id, name, template_id, owner_session_id, phase, read_only, created_at, last_change_at)
     VALUES ($1, 'Alpha', 'Retro', 'startStopContinue', 'owner', 'write', false, 0, 0)`,
    [id],
  );
}

describe("crazyIdeasRepo", () => {
  it("stores current state and lists selected ideas first", async () => {
    const first = await create("First");
    current = "2026-12-02T10:00:00.000Z";
    const second = await create("Second");
    expect((await repo.setSelected(first, true, null)).ok).toBe(true);

    const ideas = await repo.list();
    expect(ideas.map((idea) => idea.id)).toEqual([first, second]);
    expect(ideas[0]).toMatchObject({
      author: "Ada",
      selection: { boardId: null },
      status: "proposed",
    });
  });

  it("supports multiple selections and clears all selection fields on deselect", async () => {
    const first = await create("First");
    const second = await create("Second");
    await addRetro("retro-1");
    await addRetro("retro-2");
    expect((await repo.setSelected(first, true, "retro-1")).ok).toBe(true);
    expect((await repo.setSelected(second, true, "retro-2")).ok).toBe(true);
    expect((await repo.list()).filter((idea) => idea.selection)).toHaveLength(2);

    const deselected = await repo.setSelected(first, false, null);
    expect(deselected.ok).toBe(true);
    if (deselected.ok)
      expect(deselected.value).toMatchObject({
        selection: null,
        status: "proposed",
      });
  });

  it("enforces terminal selection and deselects when reopening", async () => {
    const id = await create();
    await addRetro("retro-1");
    await repo.setSelected(id, true, "retro-1");
    const done = await update(id, { status: "done" });
    expect(done.ok && done.value.selection).toBeTruthy();
    await repo.setSelected(id, false, null);
    expect((await repo.setSelected(id, true, null)).ok).toBe(false);

    const reopened = await update(id, { status: "in work" });
    expect(reopened.ok).toBe(true);
    if (reopened.ok)
      expect(reopened.value).toMatchObject({
        status: "in work",
        selection: null,
        completedAt: null,
      });
  });

  it("keeps archived ideas editable and allows restore", async () => {
    const id = await create();
    const archived = await repo.setArchived(id, true);
    expect(archived).toMatchObject({ ok: true, value: { deletedAt: current } });
    const updated = await update(id, { notes: "Still editable" });
    expect(updated).toMatchObject({
      ok: true,
      value: { notes: "Still editable", deletedAt: current },
    });
    expect((await repo.setArchived(id, false)).ok).toBe(true);
    expect((await repo.list())[0]?.deletedAt).toBeNull();
  });

  it("refuses to overwrite a change made in the meantime", async () => {
    const id = await create();
    const seen = (await repo.list())[0]!;
    expect((await update(id, { outcome: "Grace" }, seen)).ok).toBe(true);
    expect((await update(id, { notes: "Ada" }, seen)).ok).toBe(true);
    expect(await update(id, { outcome: "Ada" }, seen)).toMatchObject({
      ok: false,
      code: "conflict",
    });
    expect((await repo.list())[0]).toMatchObject({ outcome: "Grace", notes: "Ada" });
  });

  it("rejects blank ideas and unknown ids", async () => {
    expect((await repo.create({ ideaText: "  ", author: "Ada" })).ok).toBe(false);
    expect((await repo.update("not-a-uuid", { notes: "x" }, {})).ok).toBe(false);
  });
});
