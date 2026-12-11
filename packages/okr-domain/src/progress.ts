import { inPeriod } from "./periods";
import type { KeyResult, Objective } from "./types";

export const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));

export function krProgress(kr: Pick<KeyResult, "start" | "target" | "current">): number {
  const { start: s, target: t, current: c } = kr;
  if (t === s) return c >= t ? 1 : 0;
  return clamp01((c - s) / (t - s));
}

/** Position of a value on the start→target track, 0..1 (for tick marks). */
export function krPosition(kr: Pick<KeyResult, "start" | "target">, value: number): number {
  if (kr.target === kr.start) return 1;
  return clamp01((value - kr.start) / (kr.target - kr.start));
}

/** An Interim target is reached when current has passed it in the direction of the target. */
export function isReached(kr: Pick<KeyResult, "start" | "target" | "current">, value: number) {
  return kr.target >= kr.start ? kr.current >= value : kr.current <= value;
}

export type KrState = "done" | "inProgress" | "notStarted";
export function krState(kr: Pick<KeyResult, "start" | "target" | "current">): KrState {
  const p = krProgress(kr);
  return p >= 1 ? "done" : p === 0 ? "notStarted" : "inProgress";
}

export function mean(values: number[]): number | null {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

export function krsInPeriod(o: Objective, period: string, planStart: string): KeyResult[] {
  return o.keyResults.filter((k) => inPeriod(k.due, period, planStart));
}

/** Mean progress of the objective's KRs due in the period; null when there are none. */
export function objectiveProgress(o: Objective, period: string, planStart: string): number | null {
  return mean(krsInPeriod(o, period, planStart).map(krProgress));
}

export interface NextInterim {
  quarter: string;
  value: number;
  status: "achieved" | "missed" | "pending";
}

/** First interim target with quarter >= current quarter, else the last one. */
export function nextInterimTarget(kr: KeyResult, currentQuarter: string): NextInterim | null {
  const list = [...kr.interimTargets].sort((a, b) => a.quarter.localeCompare(b.quarter));
  const cq = currentQuarter;
  const next = list.find((z) => z.quarter >= cq) ?? list.at(-1);
  if (!next) return null;
  const status = isReached(kr, next.value) ? "achieved" : next.quarter < cq ? "missed" : "pending";
  return { ...next, status };
}
