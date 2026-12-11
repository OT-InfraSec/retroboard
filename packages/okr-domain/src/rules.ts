import { PLAN_QUARTERS, isQuarter, quarterIndex } from "./quarters";
import {
  fail,
  ok,
  type KeyResult,
  type Objective,
  type Person,
  type Result,
  type TrafficLight,
} from "./types";
import type { CheckInInput, KeyResultInput } from "./validation";

/** Objectives with a code first (numeric-aware), then by title. */
export function sortObjectives<T extends Pick<Objective, "code" | "title">>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    if (a.code && !b.code) return -1;
    if (!a.code && b.code) return 1;
    return (
      a.code.localeCompare(b.code, "en", { numeric: true }) || a.title.localeCompare(b.title, "en")
    );
  });
}

export const sortPeople = (list: Person[]): Person[] =>
  [...list].sort((a, b) => a.name.localeCompare(b.name, "en"));

export interface KrWrite {
  id: string;
  position: number;
  input: KeyResultInput;
  /** Value to store as `current`. */
  current: number;
  isNew: boolean;
}

export interface EditPlan {
  keyResults: KrWrite[];
  removedIds: string[];
}

/**
 * Plans the Key Result writes for an objective edit. KRs are matched by id. New KRs start at
 * `current = start`; a KR that has no value entries yet follows its (possibly edited) start;
 * otherwise `current` is untouched.
 */
export function planObjectiveEdit(
  existing: KeyResult[],
  inputs: KeyResultInput[],
  newId: () => string,
): Result<EditPlan> {
  const byId = new Map(existing.map((k) => [k.id, k]));
  const kept = new Set<string>();
  const writes: KrWrite[] = [];
  for (const [position, input] of inputs.entries()) {
    const prev = input.id !== undefined ? byId.get(input.id) : undefined;
    if (input.id !== undefined && !prev) return fail("A key result no longer exists.");
    if (prev) {
      kept.add(prev.id);
      const current = prev.valueEntries.length === 0 ? input.start : prev.current;
      writes.push({ id: prev.id, position, input, current, isNew: false });
    } else {
      writes.push({ id: newId(), position, input, current: input.start, isNew: true });
    }
  }
  const removedIds = existing.filter((k) => !kept.has(k.id)).map((k) => k.id);
  return ok({ keyResults: writes, removedIds });
}

export interface CheckInPlan {
  /** KRs whose value changed: update `current` and append a value entry. */
  changes: { keyResultId: string; value: number }[];
  trafficLight: TrafficLight;
  comment: string;
}

/**
 * Plans a Check-in. Unknown KR ids are rejected; omitted KRs are unchanged. A check-in is
 * recorded even when nothing changed.
 */
export function planCheckIn(objective: Objective, input: CheckInInput): Result<CheckInPlan> {
  const byId = new Map(objective.keyResults.map((k) => [k.id, k]));
  const changes: CheckInPlan["changes"] = [];
  for (const v of input.values) {
    const kr = byId.get(v.keyResultId);
    if (!kr) return fail("A key result no longer exists.");
    if (v.value !== kr.current) changes.push({ keyResultId: kr.id, value: v.value });
  }
  return ok({ changes, trafficLight: input.trafficLight, comment: input.comment });
}

/** Number of Key Results whose due quarter lies outside the 12 quarters from `planStart`. */
export function countOutsidePlan(objectives: Objective[], planStart: string): number {
  const st = quarterIndex(planStart);
  let n = 0;
  for (const o of objectives)
    for (const k of o.keyResults) {
      if (!isQuarter(k.due)) {
        n++;
        continue;
      }
      const d = quarterIndex(k.due) - st;
      if (d < 0 || d >= PLAN_QUARTERS) n++;
    }
  return n;
}

export function countOwnedKeyResults(objectives: Objective[], personId: string): number {
  return objectives.reduce(
    (s, o) => s + o.keyResults.filter((k) => k.ownerId === personId).length,
    0,
  );
}
