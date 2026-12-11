export const TRAFFIC_LIGHTS = ["green", "yellow", "red"] as const;
export type TrafficLight = (typeof TRAFFIC_LIGHTS)[number];

export const LIMITS = {
  personName: 80,
  personRole: 80,
  code: 8,
  objectiveTitle: 200,
  area: 60,
  krTitle: 200,
  unit: 30,
  comment: 500,
  maxKeyResults: 30,
  maxInterimTargets: 20,
} as const;

/** All moments are ISO-8601 UTC strings in snapshots; quarters are `YYYY-Qn`. */
export interface Person {
  id: string;
  name: string;
  role: string;
}

export interface InterimTarget {
  quarter: string;
  value: number;
}

export interface ValueEntry {
  at: string;
  value: number;
}

export interface KeyResult {
  id: string;
  title: string;
  ownerId: string | null;
  due: string;
  start: number;
  target: number;
  current: number;
  unit: string;
  interimTargets: InterimTarget[];
  valueEntries: ValueEntry[];
}

export interface CheckIn {
  id: string;
  at: string;
  trafficLight: TrafficLight;
  comment: string;
  author: string;
}

export interface Objective {
  id: string;
  code: string;
  title: string;
  area: string;
  trafficLight: TrafficLight;
  createdAt: string;
  version: number;
  keyResults: KeyResult[];
  checkIns: CheckIn[];
}

export interface OkrSnapshot {
  planStart: string;
  people: Person[];
  objectives: Objective[];
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };
export const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const fail = <T = never>(error: string): Result<T> => ({ ok: false, error });
