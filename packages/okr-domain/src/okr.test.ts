import { describe, expect, it } from "vitest";
import {
  allQuarters,
  columnOfQuarter,
  countOutsidePlan,
  inPeriod,
  isReached,
  krProgress,
  nextInterimTarget,
  normalizePeriod,
  objectiveProgress,
  periodOptions,
  planCheckIn,
  planObjectiveEdit,
  quarterFromIndex,
  quarterIndex,
  quarterOf,
  roadmapColumns,
  sortObjectives,
  validateCheckIn,
  validateObjective,
  validatePerson,
  validatePlanStart,
  type KeyResult,
  type Objective,
} from "./index";

const kr = (over: Partial<KeyResult> = {}): KeyResult => ({
  id: "k1",
  title: "KR",
  ownerId: null,
  due: "2026-Q4",
  start: 0,
  target: 10,
  current: 0,
  unit: "",
  interimTargets: [],
  valueEntries: [],
  ...over,
});
const obj = (krs: KeyResult[], over: Partial<Objective> = {}): Objective => ({
  id: "o1",
  code: "",
  title: "T",
  area: "",
  trafficLight: "green",
  createdAt: "2026-01-01T00:00:00Z",
  version: 1,
  keyResults: krs,
  checkIns: [],
  ...over,
});

describe("quarters", () => {
  it("round-trips indexes across year boundaries", () => {
    expect(quarterFromIndex(quarterIndex("2026-Q4") + 1)).toBe("2027-Q1");
    expect(quarterIndex("2027-Q1") - quarterIndex("2026-Q4")).toBe(1);
  });
  it("derives the quarter from a local date", () => {
    expect(quarterOf(new Date(2026, 11, 11))).toBe("2026-Q4");
    expect(quarterOf(new Date(2027, 0, 1))).toBe("2027-Q1");
  });
});

describe("progress", () => {
  it("increasing, decreasing, clamped", () => {
    expect(krProgress(kr({ current: 5 }))).toBe(0.5);
    expect(krProgress(kr({ current: 20 }))).toBe(1);
    expect(krProgress(kr({ current: -3 }))).toBe(0);
    expect(krProgress(kr({ start: 100, target: 0, current: 25 }))).toBe(0.75);
  });
  it("start == target is 1 only when reached", () => {
    expect(krProgress(kr({ start: 99, target: 99, current: 98 }))).toBe(0);
    expect(krProgress(kr({ start: 99, target: 99, current: 99 }))).toBe(1);
  });
  it("interim reached respects direction", () => {
    expect(isReached(kr({ current: 5 }), 5)).toBe(true);
    expect(isReached(kr({ current: 4 }), 5)).toBe(false);
    expect(isReached(kr({ start: 100, target: 0, current: 40 }), 50)).toBe(true);
    expect(isReached(kr({ start: 100, target: 0, current: 60 }), 50)).toBe(false);
  });
  it("objective progress is the mean of in-period KRs, null when none", () => {
    const o = obj([
      kr({ id: "a", current: 10, due: "2026-Q4" }),
      kr({ id: "b", current: 0, due: "2026-Q4" }),
      kr({ id: "c", current: 10, due: "2028-Q1" }),
    ]);
    expect(objectiveProgress(o, "P-1", "2026-Q4")).toBe(0.5);
    expect(objectiveProgress(o, "all", "2026-Q4")).toBeCloseTo(2 / 3);
    expect(objectiveProgress(o, "2030-Q1", "2026-Q4")).toBeNull();
  });
  it("next interim target: first not in the past, achieved/missed/pending", () => {
    const k = kr({
      current: 5,
      interimTargets: [
        { quarter: "2026-Q3", value: 8 },
        { quarter: "2026-Q4", value: 5 },
        { quarter: "2027-Q1", value: 9 },
      ],
    });
    expect(nextInterimTarget(k, "2026-Q4")).toMatchObject({
      quarter: "2026-Q4",
      status: "achieved",
    });
    expect(nextInterimTarget(k, "2027-Q1")).toMatchObject({
      quarter: "2027-Q1",
      status: "pending",
    });
    expect(nextInterimTarget(k, "2027-Q3")).toMatchObject({ quarter: "2027-Q1", status: "missed" });
    expect(nextInterimTarget(kr(), "2026-Q4")).toBeNull();
  });
});

describe("periods", () => {
  it("maps due quarters to plan years and quarters", () => {
    expect(inPeriod("2026-Q4", "P-1", "2026-Q4")).toBe(true);
    expect(inPeriod("2027-Q3", "P-1", "2026-Q4")).toBe(true);
    expect(inPeriod("2027-Q4", "P-1", "2026-Q4")).toBe(false);
    expect(inPeriod("2027-Q4", "P-2", "2026-Q4")).toBe(true);
    expect(inPeriod("2029-Q3", "P-3", "2026-Q4")).toBe(true);
    expect(inPeriod("2029-Q4", "all", "2026-Q4")).toBe(true);
    expect(inPeriod("2027-Q1", "2027-Q1", "2026-Q4")).toBe(true);
    expect(inPeriod("", "P-1", "2026-Q4")).toBe(false);
  });
  it("roadmap columns: 4 quarters, two halves, one year", () => {
    const st = "2026-Q4";
    expect(roadmapColumns(st).map((c) => c.key)).toEqual([
      "Y1-Q1",
      "Y1-Q2",
      "Y1-Q3",
      "Y1-Q4",
      "Y2-H1",
      "Y2-H2",
      "Y3",
    ]);
    expect(columnOfQuarter("2026-Q4", st)).toBe(0);
    expect(columnOfQuarter("2027-Q3", st)).toBe(3);
    expect(columnOfQuarter("2027-Q4", st)).toBe(4);
    expect(columnOfQuarter("2028-Q1", st)).toBe(4);
    expect(columnOfQuarter("2028-Q2", st)).toBe(5);
    expect(columnOfQuarter("2028-Q3", st)).toBe(5);
    expect(columnOfQuarter("2028-Q4", st)).toBe(6);
    expect(columnOfQuarter("2029-Q3", st)).toBe(6);
    expect(columnOfQuarter("2029-Q4", st)).toBeNull();
    expect(columnOfQuarter("2026-Q3", st)).toBeNull();
  });
  it("period options include quarters in use and fall back to P-1", () => {
    const o = obj([kr({ due: "2031-Q2" })]);
    expect(allQuarters("2026-Q4", [o])).toContain("2031-Q2");
    const opts = periodOptions("2026-Q4", [o]);
    expect(opts[0]).toEqual({ value: "all", label: "Entire plan" });
    expect(opts.slice(1, 4).map((x) => x.value)).toEqual(["P-1", "P-2", "P-3"]);
    expect(normalizePeriod("2031-Q2", opts)).toBe("2031-Q2");
    expect(normalizePeriod("2040-Q1", opts)).toBe("P-1");
    expect(normalizePeriod(null, opts)).toBe("P-1");
  });
});

describe("validation", () => {
  const goodKr = {
    title: " A ",
    ownerId: "",
    due: "2026-Q4",
    start: 0,
    target: 5,
    unit: " h ",
    interimTargets: [],
  };
  it("person", () => {
    expect(validatePerson({ name: "  ", role: "" }).ok).toBe(false);
    expect(validatePerson({ name: " Al ", role: " dev " })).toEqual({
      ok: true,
      value: { name: "Al", role: "dev" },
    });
  });
  it("objective: trims, drops empty rows, sorts interim, needs a KR", () => {
    const r = validateObjective({
      code: " O1 ",
      title: " T ",
      area: "",
      keyResults: [
        {
          ...goodKr,
          interimTargets: [
            { quarter: "2027-Q1", value: 3 },
            { quarter: "2026-Q4", value: 1 },
          ],
        },
        { ...goodKr, title: "   " },
      ],
    });
    expect(r.ok && r.value.keyResults).toHaveLength(1);
    if (r.ok) {
      expect(r.value.code).toBe("O1");
      expect(r.value.keyResults[0]).toMatchObject({ title: "A", unit: "h", ownerId: null });
      expect(r.value.keyResults[0]!.interimTargets.map((z) => z.quarter)).toEqual([
        "2026-Q4",
        "2027-Q1",
      ]);
    }
    expect(
      validateObjective({ code: "", title: "T", area: "", keyResults: [{ ...goodKr, title: "" }] })
        .ok,
    ).toBe(false);
    expect(validateObjective({ code: "", title: "", area: "", keyResults: [goodKr] }).ok).toBe(
      false,
    );
  });
  it("objective: target required, duplicate interim quarter rejected, direction not checked", () => {
    expect(
      validateObjective({
        code: "",
        title: "T",
        area: "",
        keyResults: [{ ...goodKr, target: Number.NaN }],
      }).ok,
    ).toBe(false);
    const dup = {
      ...goodKr,
      interimTargets: [
        { quarter: "2026-Q4", value: 1 },
        { quarter: "2026-Q4", value: 2 },
      ],
    };
    expect(validateObjective({ code: "", title: "T", area: "", keyResults: [dup] }).ok).toBe(false);
    const dip = {
      ...goodKr,
      interimTargets: [
        { quarter: "2026-Q4", value: 4 },
        { quarter: "2027-Q1", value: 2 },
      ],
    };
    expect(validateObjective({ code: "", title: "T", area: "", keyResults: [dip] }).ok).toBe(true);
  });
  it("check-in and plan start", () => {
    expect(validateCheckIn({ values: [], trafficLight: "pink" as never, comment: "" }).ok).toBe(
      false,
    );
    expect(
      validateCheckIn({
        values: [
          { keyResultId: "a", value: 1 },
          { keyResultId: "a", value: 2 },
        ],
        trafficLight: "red",
        comment: "",
      }).ok,
    ).toBe(false);
    expect(validatePlanStart("2019-Q4").ok).toBe(false);
    expect(validatePlanStart("2026-Q4").ok).toBe(true);
  });
});

describe("rules", () => {
  const input = (id?: string, start = 0) => ({
    id,
    title: "x",
    ownerId: null,
    due: "2026-Q4",
    start,
    target: 10,
    unit: "",
    interimTargets: [],
  });
  it("new KRs start at start; KR without history follows edited start; with history keeps current", () => {
    const fresh = kr({ id: "a", start: 0, current: 0 });
    const moved = kr({
      id: "b",
      start: 0,
      current: 7,
      valueEntries: [{ at: "2026-01-01T00:00:00Z", value: 7 }],
    });
    let n = 0;
    const r = planObjectiveEdit(
      [fresh, moved],
      [input("a", 4), input("b", 4), input(undefined, 2)],
      () => `new${++n}`,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.keyResults.map((k) => [k.id, k.current, k.isNew])).toEqual([
      ["a", 4, false],
      ["b", 7, false],
      ["new1", 2, true],
    ]);
    expect(r.value.removedIds).toEqual([]);
  });
  it("reports removed KRs and rejects unknown ids", () => {
    const r = planObjectiveEdit([kr({ id: "a" }), kr({ id: "b" })], [input("a")], () => "n");
    expect(r.ok && r.value.removedIds).toEqual(["b"]);
    expect(planObjectiveEdit([kr({ id: "a" })], [input("zzz")], () => "n").ok).toBe(false);
  });
  it("check-in only changes differing values, rejects unknown KRs, allows no-op", () => {
    const o = obj([kr({ id: "a", current: 3 }), kr({ id: "b", current: 1 })]);
    const r = planCheckIn(o, {
      values: [
        { keyResultId: "a", value: 3 },
        { keyResultId: "b", value: 2 },
      ],
      trafficLight: "red",
      comment: "c",
    });
    expect(r.ok && r.value.changes).toEqual([{ keyResultId: "b", value: 2 }]);
    expect(planCheckIn(o, { values: [], trafficLight: "green", comment: "" }).ok).toBe(true);
    expect(
      planCheckIn(o, {
        values: [{ keyResultId: "nope", value: 1 }],
        trafficLight: "green",
        comment: "",
      }).ok,
    ).toBe(false);
  });
  it("counts KRs outside the plan and sorts objectives numerically", () => {
    const o = obj([kr({ due: "2026-Q3" }), kr({ due: "2029-Q3" }), kr({ due: "2029-Q4" })]);
    expect(countOutsidePlan([o], "2026-Q4")).toBe(2);
    expect(countOutsidePlan([o], "2026-Q3")).toBe(2);
    const sorted = sortObjectives([
      { code: "", title: "b" },
      { code: "O10", title: "x" },
      { code: "O2", title: "y" },
      { code: "", title: "a" },
    ]);
    expect(sorted.map((s) => s.code + s.title)).toEqual(["O2y", "O10x", "a", "b"]);
  });
});
