import {
  PLAN_QUARTERS,
  isQuarter,
  quarterFromIndex,
  quarterIndex,
  quarterLabel,
  rangeLabel,
} from "./quarters";
import type { Objective } from "./types";

/** `all`, `P-1`..`P-3`, or a single quarter `YYYY-Qn`. */
export const DEFAULT_PERIOD = "P-1";

export const isPeriod = (p: unknown): p is string =>
  typeof p === "string" && (p === "all" || /^P-[123]$/.test(p) || isQuarter(p));

export function inPeriod(due: string, period: string, planStart: string): boolean {
  if (period === "all") return true;
  if (!isQuarter(due)) return false;
  if (period.startsWith("P-")) {
    const n = Number(period.slice(2));
    const d = quarterIndex(due) - quarterIndex(planStart);
    return d >= (n - 1) * 4 && d < n * 4;
  }
  return due === period;
}

/** The 12 plan quarters plus any due quarter in use, sorted. */
export function allQuarters(planStart: string, objectives: Objective[]): string[] {
  const start = quarterIndex(planStart);
  const set = new Set<string>();
  for (let i = 0; i < PLAN_QUARTERS; i++) set.add(quarterFromIndex(start + i));
  for (const o of objectives) for (const k of o.keyResults) if (isQuarter(k.due)) set.add(k.due);
  return [...set].sort((a, b) => quarterIndex(a) - quarterIndex(b));
}

export interface PeriodOption {
  value: string;
  label: string;
}

export function periodOptions(planStart: string, objectives: Objective[]): PeriodOption[] {
  const st = quarterIndex(planStart);
  const opts: PeriodOption[] = [{ value: "all", label: "Entire plan" }];
  for (const n of [1, 2, 3])
    opts.push({
      value: `P-${n}`,
      label: `Year ${n} (${rangeLabel(st + (n - 1) * 4, st + n * 4 - 1)})`,
    });
  for (const q of allQuarters(planStart, objectives))
    opts.push({ value: q, label: quarterLabel(q) });
  return opts;
}

export function normalizePeriod(
  period: string | null | undefined,
  options: PeriodOption[],
): string {
  return period && options.some((o) => o.value === period) ? period : DEFAULT_PERIOD;
}

export interface RoadmapColumn {
  key: string;
  label: string;
  full: string;
  year: 1 | 2 | 3;
  /** 0-based position in the roadmap. */
  index: number;
}

export function roadmapColumns(planStart: string): RoadmapColumn[] {
  const st = quarterIndex(planStart);
  const cols: RoadmapColumn[] = [0, 1, 2, 3].map((i) => ({
    key: `Y1-Q${i + 1}`,
    label: quarterLabel(quarterFromIndex(st + i)),
    full: quarterLabel(quarterFromIndex(st + i)),
    year: 1,
    index: i,
  }));
  cols.push({
    key: "Y2-H1",
    label: "1st half",
    full: `Year 2, 1st half (${rangeLabel(st + 4, st + 5)})`,
    year: 2,
    index: 4,
  });
  cols.push({
    key: "Y2-H2",
    label: "2nd half",
    full: `Year 2, 2nd half (${rangeLabel(st + 6, st + 7)})`,
    year: 2,
    index: 5,
  });
  cols.push({
    key: "Y3",
    label: "Full year",
    full: `Year 3 (${rangeLabel(st + 8, st + 11)})`,
    year: 3,
    index: 6,
  });
  return cols;
}

/** Index (0..6) of the roadmap column containing a quarter, or null when outside the plan. */
export function columnOfQuarter(quarter: string, planStart: string): number | null {
  if (!isQuarter(quarter)) return null;
  const d = quarterIndex(quarter) - quarterIndex(planStart);
  if (d < 0 || d >= PLAN_QUARTERS) return null;
  return d < 4 ? d : d < 6 ? 4 : d < 8 ? 5 : 6;
}
