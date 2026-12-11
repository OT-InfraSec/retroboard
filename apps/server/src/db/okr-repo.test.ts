import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ObjectiveInput } from "@retroboard/okr-domain";
import type { Db } from "./db";
import { okrRepo, type OkrRepo } from "./okr-repo";
import { testDb } from "./testing";

let db: Db;
let repo: OkrRepo;
let clock = Date.parse("2026-12-11T10:00:00Z");
beforeAll(async () => {
  db = await testDb();
  repo = okrRepo(db, { now: () => new Date((clock += 1000)) });
});
afterAll(() => db.close());

const kr = (over: Record<string, unknown> = {}) => ({
  title: "KR",
  ownerId: null as string | null,
  due: "2026-Q4",
  start: 0,
  target: 10,
  unit: "",
  interimTargets: [],
  ...over,
});
const objInput = (over: Partial<ObjectiveInput> = {}): ObjectiveInput => ({
  code: "O1",
  title: "Objective",
  area: "",
  keyResults: [kr()],
  ...over,
});
const must = <T>(r: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

describe("okrRepo", () => {
  it("defaults the plan start to the current quarter and can change it", async () => {
    expect((await repo.snapshot()).planStart).toBe("2026-Q4");
    must(await repo.setPlanStart("2027-Q1"));
    expect((await repo.snapshot()).planStart).toBe("2027-Q1");
    expect((await repo.setPlanStart("1999-Q1")).ok).toBe(false);
  });

  it("saves people, objectives and round-trips the snapshot", async () => {
    const p = must(await repo.savePerson(undefined, { name: " Al ", role: "dev" }));
    const o = must(
      await repo.saveObjective(
        undefined,
        objInput({
          keyResults: [
            kr({ ownerId: p.id, interimTargets: [{ quarter: "2027-Q1", value: 4 }] }),
            kr({ title: "Down", start: 100, target: 0 }),
          ],
        }),
      ),
    );
    expect(o.version).toBe(1);
    const snap = await repo.snapshot();
    const obj = snap.objectives.find((x) => x.id === o.id)!;
    expect(obj).toMatchObject({ code: "O1", trafficLight: "green", version: 1 });
    expect(obj.createdAt).toMatch(/^2026-12-11T10:\d\d:\d\d\.\d{3}Z$/);
    expect(obj.keyResults.map((k) => [k.title, k.ownerId, k.current])).toEqual([
      ["KR", p.id, 0],
      ["Down", null, 100],
    ]);
    expect(obj.keyResults[0]!.interimTargets).toEqual([{ quarter: "2027-Q1", value: 4 }]);
    expect(snap.people[0]).toMatchObject({ name: "Al", role: "dev" });
  });

  it("rejects stale versions, keeps ids on edit, bumps version, and removes dropped KRs", async () => {
    const o = must(
      await repo.saveObjective(
        undefined,
        objInput({ keyResults: [kr({ title: "a" }), kr({ title: "b" })] }),
      ),
    );
    const before = (await repo.snapshot()).objectives.find((x) => x.id === o.id)!;
    const [a] = before.keyResults;
    const edit = (version: number | undefined) =>
      repo.saveObjective(
        o.id,
        objInput({ title: "New", keyResults: [kr({ id: a!.id, title: "a2", start: 3 })] }),
        version,
      );
    const stale = await edit(7);
    expect(stale.ok === false && stale.code).toBe("conflict");
    const saved = must(await edit(1));
    expect(saved.version).toBe(2);
    const after = (await repo.snapshot()).objectives.find((x) => x.id === o.id)!;
    expect(after.title).toBe("New");
    expect(after.keyResults).toHaveLength(1);
    expect(after.keyResults[0]).toMatchObject({ id: a!.id, title: "a2", current: 3 }); // no history: follows start
    const missing = await repo.saveObjective("00000000-0000-4000-8000-000000000000", objInput(), 1);
    expect(missing.ok === false && missing.code).toBe("notFound");
  });

  it("check-ins record value entries only on change, never bump version, and keep current on later start edits", async () => {
    const o = must(
      await repo.saveObjective(
        undefined,
        objInput({ keyResults: [kr({ title: "a" }), kr({ title: "b" })] }),
      ),
    );
    let s = (await repo.snapshot()).objectives.find((x) => x.id === o.id)!;
    const [a, b] = s.keyResults;
    must(
      await repo.postCheckIn(
        o.id,
        {
          values: [
            { keyResultId: a!.id, value: 6 },
            { keyResultId: b!.id, value: 0 },
          ],
          trafficLight: "red",
          comment: " late ",
        },
        " Pat ",
      ),
    );
    must(await repo.postCheckIn(o.id, { values: [], trafficLight: "yellow", comment: "" }, "Pat"));
    s = (await repo.snapshot()).objectives.find((x) => x.id === o.id)!;
    expect(s.version).toBe(1);
    expect(s.trafficLight).toBe("yellow");
    expect(s.checkIns.map((c) => [c.trafficLight, c.comment, c.author])).toEqual([
      ["red", "late", "Pat"],
      ["yellow", "", "Pat"],
    ]);
    expect(s.keyResults[0]!.valueEntries.map((e) => e.value)).toEqual([6]);
    expect(s.keyResults[1]!.valueEntries).toEqual([]);
    must(
      await repo.saveObjective(
        o.id,
        objInput({ keyResults: [kr({ id: a!.id, start: 4 }), kr({ id: b!.id, start: 4 })] }),
        1,
      ),
    );
    s = (await repo.snapshot()).objectives.find((x) => x.id === o.id)!;
    expect(s.keyResults.map((k) => k.current)).toEqual([6, 4]); // history keeps current; none follows start
    expect(
      (
        await repo.postCheckIn(
          o.id,
          {
            values: [{ keyResultId: "00000000-0000-4000-8000-000000000000", value: 1 }],
            trafficLight: "green",
            comment: "",
          },
          "Pat",
        )
      ).ok,
    ).toBe(false);
    expect(
      (await repo.postCheckIn(o.id, { values: [], trafficLight: "green", comment: "" }, "  ")).ok,
    ).toBe(false);
  });

  it("deleting a person clears owners atomically and reports the count; deleting an objective cascades", async () => {
    const p = must(await repo.savePerson(undefined, { name: "Zed", role: "" }));
    const o = must(
      await repo.saveObjective(
        undefined,
        objInput({ keyResults: [kr({ ownerId: p.id }), kr({ ownerId: p.id })] }),
      ),
    );
    expect(must(await repo.deletePerson(p.id)).affectedKeyResults).toBe(2);
    let s = await repo.snapshot();
    expect(s.people.find((x) => x.id === p.id)).toBeUndefined();
    expect(
      s.objectives.find((x) => x.id === o.id)!.keyResults.every((k) => k.ownerId === null),
    ).toBe(true);
    expect((await repo.deletePerson(p.id)).ok).toBe(false);
    must(await repo.postCheckIn(o.id, { values: [], trafficLight: "green", comment: "" }, "Pat"));
    must(await repo.deleteObjective(o.id));
    s = await repo.snapshot();
    expect(s.objectives.find((x) => x.id === o.id)).toBeUndefined();
    for (const t of [
      "okr_key_results",
      "okr_check_ins",
      "okr_value_entries",
      "okr_interim_targets",
    ]) {
      const r = await db.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM ${t} WHERE ${t === "okr_value_entries" || t === "okr_interim_targets" ? "key_result_id NOT IN (SELECT id FROM okr_key_results)" : "objective_id = $1"}`,
        t === "okr_value_entries" || t === "okr_interim_targets" ? [] : [o.id],
      );
      expect(r.rows[0]!.n).toBe(0);
    }
  });

  it("rejects unknown owners", async () => {
    const r = await repo.saveObjective(
      undefined,
      objInput({ keyResults: [kr({ ownerId: "00000000-0000-4000-8000-000000000000" })] }),
    );
    expect(r.ok).toBe(false);
  });
});
