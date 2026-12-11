import { randomUUID } from "node:crypto";
import {
  planCheckIn,
  planObjectiveEdit,
  quarterOfUtc,
  validateCheckIn,
  validateObjective,
  validatePerson,
  validatePlanStart,
  type CheckIn,
  type CheckInInput,
  type KeyResult,
  type Objective,
  type ObjectiveInput,
  type OkrSnapshot,
  type Person,
  type PersonInput,
  type TrafficLight,
} from "@retroboard/okr-domain";
import type { Db, Queryable } from "./db";

export type OkrError = "notFound" | "conflict" | "invalid" | "nameRequired";
export type OkrResult<T> = { ok: true; value: T } | { ok: false; code: OkrError; error: string };

const done = <T>(value: T): OkrResult<T> => ({ ok: true, value });
const err = (code: OkrError, error: string): OkrResult<never> => ({ ok: false, code, error });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (s: unknown): s is string => typeof s === "string" && UUID.test(s);

const ISO = `'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'`;
const iso = (col: string) => `to_char(${col} AT TIME ZONE 'UTC', ${ISO})`;

export interface OkrRepoOptions {
  now?: () => Date;
  newId?: () => string;
}

export interface OkrRepo {
  snapshot(): Promise<OkrSnapshot>;
  /** Creates (no id) or updates a person. */
  savePerson(id: string | undefined, input: PersonInput): Promise<OkrResult<{ id: string }>>;
  /** Removes the person; their key results lose their owner. Returns the number affected. */
  deletePerson(id: string): Promise<OkrResult<{ affectedKeyResults: number }>>;
  /** Creates (no id) or edits an objective; edits require the version the editor saw. */
  saveObjective(
    id: string | undefined,
    input: ObjectiveInput,
    expectedVersion?: number,
  ): Promise<OkrResult<{ id: string; version: number }>>;
  deleteObjective(id: string): Promise<OkrResult<null>>;
  postCheckIn(
    objectiveId: string,
    input: CheckInInput,
    author: string,
  ): Promise<OkrResult<{ id: string }>>;
  setPlanStart(planStart: string): Promise<OkrResult<null>>;
  /** Replaces the whole plan (people, objectives, history, plan start) in one transaction. */
  replaceSnapshot(snapshot: OkrSnapshot): Promise<OkrResult<null>>;
}

interface KrRow {
  id: string;
  objective_id: string;
  title: string;
  owner_id: string | null;
  due: string;
  start: number;
  target: number;
  current: number;
  unit: string;
}

const krFrom = (r: KrRow): KeyResult => ({
  id: r.id,
  title: r.title,
  ownerId: r.owner_id,
  due: r.due,
  start: Number(r.start),
  target: Number(r.target),
  current: Number(r.current),
  unit: r.unit,
  interimTargets: [],
  valueEntries: [],
});

const KR_COLS = `id, objective_id, title, owner_id, due, start_value::float8 AS start,
  target_value::float8 AS target, current_value::float8 AS current, unit`;

export function okrRepo(db: Db, opts: OkrRepoOptions = {}): OkrRepo {
  const now = opts.now ?? (() => new Date());
  const newId = opts.newId ?? randomUUID;

  async function ensurePlanStart(q: Queryable): Promise<string> {
    await q.query(
      "INSERT INTO okr_plan_config (singleton, plan_start) VALUES (true, $1) ON CONFLICT DO NOTHING",
      [quarterOfUtc(now())],
    );
    const r = await q.query<{ plan_start: string }>("SELECT plan_start FROM okr_plan_config");
    return r.rows[0]!.plan_start;
  }

  /** Key Results of one objective, with value entries (used to decide "has history"). */
  async function loadKeyResults(q: Queryable, objectiveId: string): Promise<KeyResult[]> {
    const krs = (
      await q.query<KrRow>(
        `SELECT ${KR_COLS} FROM okr_key_results WHERE objective_id = $1 ORDER BY position`,
        [objectiveId],
      )
    ).rows.map(krFrom);
    if (!krs.length) return krs;
    const byId = new Map(krs.map((k) => [k.id, k]));
    const entries = await q.query<{ key_result_id: string; at: string; value: number }>(
      `SELECT e.key_result_id, ${iso("e.at")} AS at, e.value::float8 AS value
       FROM okr_value_entries e JOIN okr_key_results k ON k.id = e.key_result_id
       WHERE k.objective_id = $1 ORDER BY e.seq`,
      [objectiveId],
    );
    for (const e of entries.rows)
      byId.get(e.key_result_id)?.valueEntries.push({ at: e.at, value: Number(e.value) });
    return krs;
  }

  async function ownersExist(q: Queryable, input: ObjectiveInput): Promise<boolean> {
    const ids = new Set(input.keyResults.map((k) => k.ownerId).filter((x): x is string => !!x));
    for (const id of ids) {
      if (!isUuid(id)) return false;
      const r = await q.query("SELECT 1 FROM okr_people WHERE id = $1", [id]);
      if (!r.rows.length) return false;
    }
    return true;
  }

  return {
    async snapshot() {
      return db.transaction(async (q) => {
        const planStart = await ensurePlanStart(q);
        const people = (
          await q.query<Person>("SELECT id, name, role FROM okr_people ORDER BY lower(name), id")
        ).rows;
        const objRows = (
          await q.query<{
            id: string;
            code: string;
            title: string;
            area: string;
            traffic_light: TrafficLight;
            created_at: string;
            version: number;
          }>(
            `SELECT id, code, title, area, traffic_light, ${iso("created_at")} AS created_at, version
             FROM okr_objectives ORDER BY created_at, id`,
          )
        ).rows;
        const krRows = (
          await q.query<KrRow>(
            `SELECT ${KR_COLS} FROM okr_key_results ORDER BY objective_id, position`,
          )
        ).rows;
        const krs = new Map<string, KeyResult>();
        const byObjective = new Map<string, KeyResult[]>();
        for (const r of krRows) {
          const k = krFrom(r);
          krs.set(k.id, k);
          const list = byObjective.get(r.objective_id) ?? [];
          list.push(k);
          byObjective.set(r.objective_id, list);
        }
        const interim = await q.query<{ key_result_id: string; quarter: string; value: number }>(
          "SELECT key_result_id, quarter, value::float8 AS value FROM okr_interim_targets ORDER BY quarter",
        );
        for (const z of interim.rows)
          krs
            .get(z.key_result_id)
            ?.interimTargets.push({ quarter: z.quarter, value: Number(z.value) });
        const entries = await q.query<{ key_result_id: string; at: string; value: number }>(
          `SELECT key_result_id, ${iso("at")} AS at, value::float8 AS value FROM okr_value_entries ORDER BY seq`,
        );
        for (const e of entries.rows)
          krs.get(e.key_result_id)?.valueEntries.push({ at: e.at, value: Number(e.value) });
        const cks = await q.query<CheckIn & { objective_id: string }>(
          `SELECT id, objective_id, ${iso("at")} AS at, traffic_light AS "trafficLight", comment, author
           FROM okr_check_ins ORDER BY seq`,
        );
        const checkIns = new Map<string, CheckIn[]>();
        for (const c of cks.rows) {
          const { objective_id, ...rest } = c;
          const list = checkIns.get(objective_id) ?? [];
          list.push(rest);
          checkIns.set(objective_id, list);
        }
        const objectives: Objective[] = objRows.map((o) => ({
          id: o.id,
          code: o.code,
          title: o.title,
          area: o.area,
          trafficLight: o.traffic_light,
          createdAt: o.created_at,
          version: o.version,
          keyResults: byObjective.get(o.id) ?? [],
          checkIns: checkIns.get(o.id) ?? [],
        }));
        return { planStart, people, objectives };
      });
    },

    async savePerson(id, input) {
      const v = validatePerson(input);
      if (!v.ok) return err("invalid", v.error);
      if (id === undefined) {
        const nid = newId();
        await db.query("INSERT INTO okr_people (id, name, role) VALUES ($1, $2, $3)", [
          nid,
          v.value.name,
          v.value.role,
        ]);
        return done({ id: nid });
      }
      if (!isUuid(id)) return err("notFound", "This person no longer exists.");
      const r = await db.query(
        "UPDATE okr_people SET name = $2, role = $3 WHERE id = $1 RETURNING id",
        [id, v.value.name, v.value.role],
      );
      return r.rows.length ? done({ id }) : err("notFound", "This person no longer exists.");
    },

    async deletePerson(id) {
      if (!isUuid(id)) return err("notFound", "This person no longer exists.");
      return db.transaction(async (q) => {
        const n = await q.query<{ n: number }>(
          "SELECT count(*)::int AS n FROM okr_key_results WHERE owner_id = $1",
          [id],
        );
        const r = await q.query("DELETE FROM okr_people WHERE id = $1 RETURNING id", [id]);
        if (!r.rows.length) return err("notFound", "This person no longer exists.");
        return done({ affectedKeyResults: n.rows[0]!.n });
      });
    },

    async saveObjective(id, rawInput, expectedVersion) {
      const v = validateObjective(rawInput);
      if (!v.ok) return err("invalid", v.error);
      const input = v.value;
      if (id !== undefined && !isUuid(id))
        return err("notFound", "This objective no longer exists.");
      return db.transaction(async (q) => {
        if (!(await ownersExist(q, input))) return err("invalid", "An owner no longer exists.");
        const objectiveId = id ?? newId();
        let existing: KeyResult[] = [];
        let version = 1;
        if (id === undefined) {
          await q.query(
            `INSERT INTO okr_objectives (id, code, title, area, created_at, version)
             VALUES ($1, $2, $3, $4, $5, 1)`,
            [objectiveId, input.code, input.title, input.area, now().toISOString()],
          );
        } else {
          const cur = await q.query<{ version: number }>(
            "SELECT version FROM okr_objectives WHERE id = $1 FOR UPDATE",
            [id],
          );
          if (!cur.rows.length) return err("notFound", "This objective no longer exists.");
          if (cur.rows[0]!.version !== expectedVersion)
            return err("conflict", "This objective changed. Close the dialog and reopen it.");
          version = cur.rows[0]!.version + 1;
          existing = await loadKeyResults(q, id);
          await q.query(
            "UPDATE okr_objectives SET code = $2, title = $3, area = $4, version = $5 WHERE id = $1",
            [id, input.code, input.title, input.area, version],
          );
        }
        const plan = planObjectiveEdit(existing, input.keyResults, newId);
        if (!plan.ok) return err("invalid", plan.error);
        for (const rid of plan.value.removedIds)
          await q.query("DELETE FROM okr_key_results WHERE id = $1", [rid]);
        for (const w of plan.value.keyResults) {
          const k = w.input;
          if (w.isNew)
            await q.query(
              `INSERT INTO okr_key_results
                 (id, objective_id, position, title, owner_id, due, start_value, target_value, current_value, unit)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
              [
                w.id,
                objectiveId,
                w.position,
                k.title,
                k.ownerId,
                k.due,
                k.start,
                k.target,
                w.current,
                k.unit,
              ],
            );
          else
            await q.query(
              `UPDATE okr_key_results SET position=$2, title=$3, owner_id=$4, due=$5, start_value=$6,
                 target_value=$7, current_value=$8, unit=$9 WHERE id = $1`,
              [w.id, w.position, k.title, k.ownerId, k.due, k.start, k.target, w.current, k.unit],
            );
          await q.query("DELETE FROM okr_interim_targets WHERE key_result_id = $1", [w.id]);
          for (const z of k.interimTargets)
            await q.query(
              "INSERT INTO okr_interim_targets (key_result_id, quarter, value) VALUES ($1,$2,$3)",
              [w.id, z.quarter, z.value],
            );
        }
        return done({ id: objectiveId, version });
      });
    },

    async deleteObjective(id) {
      if (!isUuid(id)) return err("notFound", "This objective no longer exists.");
      const r = await db.query("DELETE FROM okr_objectives WHERE id = $1 RETURNING id", [id]);
      return r.rows.length ? done(null) : err("notFound", "This objective no longer exists.");
    },

    async postCheckIn(objectiveId, rawInput, author) {
      const v = validateCheckIn(rawInput);
      if (!v.ok) return err("invalid", v.error);
      const name = author.trim();
      if (!name) return err("invalid", "Please enter your name first.");
      if (!isUuid(objectiveId)) return err("notFound", "This objective no longer exists.");
      for (const x of v.value.values)
        if (!isUuid(x.keyResultId)) return err("invalid", "A key result no longer exists.");
      return db.transaction(async (q) => {
        // Locks the row so check-ins and edits of one objective are serialised.
        const cur = await q.query("SELECT 1 FROM okr_objectives WHERE id = $1 FOR UPDATE", [
          objectiveId,
        ]);
        if (!cur.rows.length) return err("notFound", "This objective no longer exists.");
        const keyResults = await loadKeyResults(q, objectiveId);
        const plan = planCheckIn({ keyResults } as Objective, v.value);
        if (!plan.ok) return err("invalid", plan.error);
        const at = now().toISOString();
        for (const c of plan.value.changes) {
          await q.query("UPDATE okr_key_results SET current_value = $2 WHERE id = $1", [
            c.keyResultId,
            c.value,
          ]);
          await q.query(
            "INSERT INTO okr_value_entries (id, key_result_id, at, value) VALUES ($1,$2,$3,$4)",
            [newId(), c.keyResultId, at, c.value],
          );
        }
        // The objective's version is deliberately not bumped by check-ins.
        await q.query("UPDATE okr_objectives SET traffic_light = $2 WHERE id = $1", [
          objectiveId,
          plan.value.trafficLight,
        ]);
        const cid = newId();
        await q.query(
          `INSERT INTO okr_check_ins (id, objective_id, at, traffic_light, comment, author)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [cid, objectiveId, at, plan.value.trafficLight, plan.value.comment, name],
        );
        return done({ id: cid });
      });
    },

    async replaceSnapshot(snapshot) {
      return db.transaction(async (q) => {
        // Deleting objectives cascades to key results, interim targets, value entries and check-ins.
        await q.query("DELETE FROM okr_objectives");
        await q.query("DELETE FROM okr_people");
        await q.query(
          `INSERT INTO okr_plan_config (singleton, plan_start) VALUES (true, $1)
           ON CONFLICT (singleton) DO UPDATE SET plan_start = EXCLUDED.plan_start`,
          [snapshot.planStart],
        );
        for (const p of snapshot.people)
          await q.query("INSERT INTO okr_people (id, name, role) VALUES ($1, $2, $3)", [
            p.id,
            p.name,
            p.role,
          ]);
        for (const o of snapshot.objectives) {
          await q.query(
            `INSERT INTO okr_objectives (id, code, title, area, traffic_light, created_at, version)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [o.id, o.code, o.title, o.area, o.trafficLight, o.createdAt, o.version],
          );
          for (const [position, k] of o.keyResults.entries()) {
            await q.query(
              `INSERT INTO okr_key_results
                 (id, objective_id, position, title, owner_id, due, start_value, target_value, current_value, unit)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
              [
                k.id,
                o.id,
                position,
                k.title,
                k.ownerId,
                k.due,
                k.start,
                k.target,
                k.current,
                k.unit,
              ],
            );
            for (const z of k.interimTargets)
              await q.query(
                "INSERT INTO okr_interim_targets (key_result_id, quarter, value) VALUES ($1,$2,$3)",
                [k.id, z.quarter, z.value],
              );
            for (const e of k.valueEntries)
              await q.query(
                "INSERT INTO okr_value_entries (id, key_result_id, at, value) VALUES ($1,$2,$3,$4)",
                [newId(), k.id, e.at, e.value],
              );
          }
          for (const c of o.checkIns)
            await q.query(
              `INSERT INTO okr_check_ins (id, objective_id, at, traffic_light, comment, author)
               VALUES ($1,$2,$3,$4,$5,$6)`,
              [c.id, o.id, c.at, c.trafficLight, c.comment, c.author],
            );
        }
        return done(null);
      });
    },

    async setPlanStart(planStart) {
      const v = validatePlanStart(planStart);
      if (!v.ok) return err("invalid", v.error);
      await db.query(
        `INSERT INTO okr_plan_config (singleton, plan_start) VALUES (true, $1)
         ON CONFLICT (singleton) DO UPDATE SET plan_start = EXCLUDED.plan_start`,
        [v.value],
      );
      return done(null);
    },
  };
}
