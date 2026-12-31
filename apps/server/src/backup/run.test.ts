import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Board, BoardSummary } from "@retroboard/domain";
import type { OkrSnapshot } from "@retroboard/okr-domain";
import type { Db } from "../db/db";
import { crazyIdeasRepo } from "../db/crazy-ideas-repo";
import { okrRepo } from "../db/okr-repo";
import { boardRepo } from "../db/repo";
import { testDb } from "../db/testing";
import { backupFileName } from "./retention";
import { runBackup } from "./run";
import { buildBackup, BACKUP_FORMAT, BACKUP_VERSION } from "./snapshot";

let db: Db;
let dir: string;

beforeEach(async () => {
  db = await testDb();
  dir = await mkdtemp(join(tmpdir(), "retroboard-backup-test-"));
});
afterEach(async () => {
  await db.close();
  await rm(dir, { recursive: true, force: true });
});

const sources = () => ({
  boards: boardRepo(db),
  okr: okrRepo(db),
  crazyIdeas: crazyIdeasRepo(db),
});

/** Creates an empty file per name, as if earlier nights had written them. */
async function seed(names: string[]) {
  for (const n of names) await writeFile(join(dir, n), "{}");
}

const names = () => readdir(dir);

describe("buildBackup", () => {
  it("includes every board with its cards and the OKR plan", async () => {
    const board: Board = {
      id: "b1",
      teamId: "Alpha",
      name: "Sprint 1",
      templateId: "startStopContinue",
      ownerSessionId: "s1",
      phase: "write",
      readOnly: false,
      createdAt: Date.parse("2026-12-01T10:00:00Z"),
      lastChangeAt: Date.parse("2026-12-01T10:00:00Z"),
      columns: [{ id: "c1", name: "Start" }],
      cards: [
        {
          id: "card1",
          columnId: "c1",
          text: "Pair more",
          authorName: "Ada",
          authorSessionId: "s1",
          createdAt: Date.parse("2026-12-01T10:01:00Z"),
          groupId: null,
          revealed: true,
        },
      ],
      participants: [{ sessionId: "s1", publicId: "p1", name: "Ada" }],
      discussionOrder: [],
      currentTopicId: null,
      currentTopicStartedAt: null,
      topicStats: {},
      issues: [],
    };
    await boardRepo(db).save(board);
    await db.query(
      "INSERT INTO okr_people (id, name, role) VALUES ('11111111-1111-4111-8111-111111111111', 'Ada', '')",
    );

    const now = new Date("2026-12-11T02:00:00Z");
    const payload = await buildBackup(sources(), now);

    expect(payload.format).toBe(BACKUP_FORMAT);
    expect(payload.version).toBe(BACKUP_VERSION);
    expect(payload.createdAt).toBe("2026-12-11T02:00:00.000Z");
    expect(payload.boards).toHaveLength(1);
    expect(payload.boards[0]).toEqual(board);
    expect(payload.okr.people.map((p) => p.name)).toEqual(["Ada"]);
    expect(payload.okr.planStart).toMatch(/^\d{4}-Q[1-4]$/);
  });

  it("includes active and archived crazy ideas", async () => {
    const repo = crazyIdeasRepo(db);
    const active = await repo.create({ ideaText: "Active", author: "Ada" });
    const archived = await repo.create({ ideaText: "Archived", author: "Grace" });
    if (!active.ok || !archived.ok) throw new Error("could not create test ideas");
    await repo.setArchived(archived.value.id, true);

    const payload = await buildBackup(sources(), new Date("2026-12-11T02:00:00Z"));
    expect(payload.crazyIdeas).toHaveLength(2);
    expect(payload.crazyIdeas.find((idea) => idea.id === active.value.id)?.deletedAt).toBeNull();
    expect(
      payload.crazyIdeas.find((idea) => idea.id === archived.value.id)?.deletedAt,
    ).not.toBeNull();
  });

  it("skips a board that disappears between listing and loading", async () => {
    const fake = {
      boards: {
        listSummaries: async (): Promise<BoardSummary[]> => [
          { id: "gone", name: "x", teamId: "Alpha", createdAt: 0, lastChangeAt: 0 },
        ],
        load: async () => null,
      },
      okr: {
        snapshot: async (): Promise<OkrSnapshot> => ({
          planStart: "2026-Q4",
          people: [],
          objectives: [],
        }),
      },
      crazyIdeas: { list: async () => [] },
    };
    const payload = await buildBackup(fake, new Date("2026-12-11T02:00:00Z"));
    expect(payload.boards).toEqual([]);
  });
});

describe("runBackup", () => {
  it("writes today's backup as readable JSON with boards and OKR data", async () => {
    const now = new Date("2026-12-11T02:00:00Z");
    const result = await runBackup({ dir, now, ...sources() });

    expect(result.file).toBe(join(dir, backupFileName("2026-12-11")));
    expect(result.removed).toEqual([]);
    const parsed = JSON.parse(await readFile(result.file, "utf8"));
    expect(parsed.format).toBe(BACKUP_FORMAT);
    expect(parsed.boards).toEqual([]);
    expect(parsed.okr.objectives).toEqual([]);
    expect(parsed.crazyIdeas).toEqual([]);
  });

  it("writes the file with owner-only permissions", async () => {
    const result = await runBackup({ dir, now: new Date("2026-12-11T02:00:00Z"), ...sources() });
    expect((await stat(result.file)).mode & 0o777).toBe(0o600);
  });

  it("removes backups that the retention rules no longer keep", async () => {
    await seed([
      backupFileName("2026-08-15"),
      backupFileName("2026-10-20"), // newest of October: kept
      backupFileName("2026-10-02"),
      backupFileName("2026-11-30"), // newest of November: kept
      backupFileName("2026-12-05"), // inside the window: kept
    ]);
    const result = await runBackup({ dir, now: new Date("2026-12-11T02:00:00Z"), ...sources() });

    expect(result.removed).toEqual([backupFileName("2026-08-15"), backupFileName("2026-10-02")]);
    expect((await names()).sort()).toEqual(
      [
        backupFileName("2026-10-20"),
        backupFileName("2026-11-30"),
        backupFileName("2026-12-05"),
        backupFileName("2026-12-11"),
      ].sort(),
    );
  });

  it("leaves files it does not recognise alone", async () => {
    await seed([
      "notes.txt",
      "retroboard-backup-2000-01-01.json.keep",
      backupFileName("2000-01-01"),
    ]);
    await runBackup({ dir, now: new Date("2026-12-11T02:00:00Z"), ...sources() });
    expect((await names()).sort()).toEqual(
      ["notes.txt", "retroboard-backup-2000-01-01.json.keep", backupFileName("2026-12-11")].sort(),
    );
  });

  it("running twice on the same day replaces that day's file and keeps the rest", async () => {
    await seed([backupFileName("2026-12-10")]);
    const now = new Date("2026-12-11T02:00:00Z");
    await runBackup({ dir, now, ...sources() });
    await runBackup({ dir, now, ...sources() });
    expect((await names()).sort()).toEqual(
      [backupFileName("2026-12-10"), backupFileName("2026-12-11")].sort(),
    );
  });

  it("removes nothing and leaves no temp file behind when the build fails", async () => {
    await seed([backupFileName("2000-01-01")]);
    const broken = {
      boards: {
        listSummaries: async () => {
          throw new Error("database down");
        },
        load: async () => null,
      },
      okr: { snapshot: async () => ({ planStart: "2026-Q4", people: [], objectives: [] }) },
      crazyIdeas: { list: async () => [] },
    };
    await expect(
      runBackup({ dir, now: new Date("2026-12-11T02:00:00Z"), ...broken }),
    ).rejects.toThrow("database down");
    expect(await names()).toEqual([backupFileName("2000-01-01")]);
  });

  it("creates the directory when it does not exist yet", async () => {
    const nested = join(dir, "nightly", "exports");
    const result = await runBackup({
      dir: nested,
      now: new Date("2026-12-11T02:00:00Z"),
      ...sources(),
    });
    expect(await readdir(nested)).toEqual([backupFileName("2026-12-11")]);
    expect(result.file).toBe(join(nested, backupFileName("2026-12-11")));
  });

  it("does not remove anything when writing the new file fails", async () => {
    // A file where the directory should be makes the write fail before any deletion.
    const blocker = join(dir, "blocked");
    await writeFile(blocker, "not a directory");
    await expect(
      runBackup({ dir: join(blocker, "sub"), now: new Date("2026-12-11T02:00:00Z"), ...sources() }),
    ).rejects.toThrow();
    expect(await names()).toEqual(["blocked"]);
  });
});
