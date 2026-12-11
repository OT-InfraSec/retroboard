import { isQuarter, compareQuarters, isValidPlanStart } from "./quarters";
import { LIMITS, TRAFFIC_LIGHTS, fail, ok, type Result, type TrafficLight } from "./types";

export interface PersonInput {
  name: string;
  role: string;
}

export interface KeyResultInput {
  /** Present when editing an existing KR. */
  id?: string;
  title: string;
  ownerId: string | null;
  due: string;
  start: number;
  target: number;
  unit: string;
  interimTargets: { quarter: string; value: number }[];
}

export interface ObjectiveInput {
  code: string;
  title: string;
  area: string;
  keyResults: KeyResultInput[];
}

export interface CheckInInput {
  values: { keyResultId: string; value: number }[];
  trafficLight: TrafficLight;
  comment: string;
}

const trim = (s: unknown): string => (typeof s === "string" ? s.trim() : "");
const isNum = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

export function validatePerson(input: PersonInput): Result<PersonInput> {
  const name = trim(input.name);
  const role = trim(input.role);
  if (!name) return fail("Please enter a name.");
  if (name.length > LIMITS.personName) return fail("The name is too long.");
  if (role.length > LIMITS.personRole) return fail("The role is too long.");
  return ok({ name, role });
}

/**
 * Normalises and validates an objective definition. Key Result rows with an empty title are
 * dropped; interim targets are sorted by quarter.
 */
export function validateObjective(input: ObjectiveInput): Result<ObjectiveInput> {
  const title = trim(input.title);
  const code = trim(input.code);
  const area = trim(input.area);
  if (!title) return fail("Please name the objective.");
  if (title.length > LIMITS.objectiveTitle) return fail("The objective title is too long.");
  if (code.length > LIMITS.code) return fail("The code is too long.");
  if (area.length > LIMITS.area) return fail("The area is too long.");

  const krs: KeyResultInput[] = [];
  const seen = new Set<string>();
  for (const k of input.keyResults) {
    const kt = trim(k.title);
    if (!kt) continue;
    if (kt.length > LIMITS.krTitle) return fail("A key result title is too long.");
    if (!isNum(k.target)) return fail("Every key result needs a target value.");
    const start = isNum(k.start) ? k.start : 0;
    if (!isQuarter(k.due)) return fail("Every key result needs a due quarter.");
    const unit = trim(k.unit);
    if (unit.length > LIMITS.unit) return fail("A unit is too long.");
    if (k.id !== undefined) {
      if (seen.has(k.id)) return fail("Duplicate key result.");
      seen.add(k.id);
    }
    if (k.interimTargets.length > LIMITS.maxInterimTargets)
      return fail("Too many interim targets.");
    const quarters = new Set<string>();
    for (const z of k.interimTargets) {
      if (!isQuarter(z.quarter) || !isNum(z.value)) return fail("Invalid interim target.");
      if (quarters.has(z.quarter)) return fail("Each quarter may have only one interim target.");
      quarters.add(z.quarter);
    }
    krs.push({
      id: k.id,
      title: kt,
      ownerId: k.ownerId || null,
      due: k.due,
      start,
      target: k.target,
      unit,
      interimTargets: [...k.interimTargets].sort((a, b) => compareQuarters(a.quarter, b.quarter)),
    });
  }
  if (!krs.length) return fail("Please add at least one key result.");
  if (krs.length > LIMITS.maxKeyResults) return fail("Too many key results.");
  return ok({ code, title, area, keyResults: krs });
}

export function validateCheckIn(input: CheckInInput): Result<CheckInInput> {
  if (!TRAFFIC_LIGHTS.includes(input.trafficLight)) return fail("Please choose a traffic light.");
  const comment = trim(input.comment);
  if (comment.length > LIMITS.comment) return fail("The comment is too long.");
  const ids = new Set<string>();
  for (const v of input.values) {
    if (!isNum(v.value)) return fail("Values must be numbers.");
    if (ids.has(v.keyResultId)) return fail("Duplicate key result.");
    ids.add(v.keyResultId);
  }
  return ok({ values: input.values, trafficLight: input.trafficLight, comment });
}

export function validatePlanStart(planStart: string): Result<string> {
  return isValidPlanStart(planStart)
    ? ok(planStart)
    : fail("Please enter a year between 2020 and 2100.");
}
