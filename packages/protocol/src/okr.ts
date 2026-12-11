import { z } from "zod";
import { isValidPlanStart, LIMITS, TRAFFIC_LIGHTS, type OkrSnapshot } from "@retroboard/okr-domain";

/** OKR commands carry whole objectives, so they get a larger limit than board messages. */
export const MAX_OKR_MESSAGE_BYTES = 32 * 1024;

const id = z.string().min(1).max(64);
const quarter = z.string().regex(/^\d{4}-Q[1-4]$/);
const num = z.number().finite();
const light = z.enum(["green", "yellow", "red"]);

const KeyResultInput = z.object({
  id: id.optional(),
  title: z.string().max(200),
  ownerId: id.nullable(),
  due: quarter,
  start: num,
  target: num,
  unit: z.string().max(30),
  interimTargets: z.array(z.object({ quarter, value: num })).max(20),
});

/** Author names and session ids are never client-supplied. */
export const OkrClientMessage = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("savePerson"),
    id: id.optional(),
    name: z.string().max(80),
    role: z.string().max(80),
  }),
  z.object({ type: z.literal("deletePerson"), id }),
  z.object({
    type: z.literal("saveObjective"),
    id: id.optional(),
    /** The version the editor was opened with (required when `id` is set). */
    version: z.number().int().optional(),
    code: z.string().max(8),
    title: z.string().max(200),
    area: z.string().max(60),
    keyResults: z.array(KeyResultInput).max(30),
  }),
  z.object({ type: z.literal("deleteObjective"), id }),
  z.object({
    type: z.literal("postCheckIn"),
    objectiveId: id,
    values: z.array(z.object({ keyResultId: id, value: num })).max(30),
    trafficLight: light,
    comment: z.string().max(500),
  }),
  z.object({ type: z.literal("setPlanStart"), planStart: quarter }),
]);
export type OkrClientMessage = z.infer<typeof OkrClientMessage>;

export const OkrClientEnvelope = z
  .object({ requestId: z.string().max(64).optional() })
  .and(OkrClientMessage);

export type OkrErrorCode =
  "invalid" | "notFound" | "conflict" | "nameRequired" | "rateLimited" | "badMessage" | "internal";

export type OkrServerMessage =
  | { type: "okrState"; snapshot: OkrSnapshot; serverTime: number }
  | {
      type: "ok";
      requestId?: string;
      id?: string;
      version?: number;
      affectedKeyResults?: number;
    }
  | { type: "error"; code: OkrErrorCode; message: string; requestId?: string };

/** Import files are whole plans, so they get a much larger limit than live commands. */
export const MAX_OKR_IMPORT_BYTES = 5 * 1024 * 1024;

export const OKR_EXPORT_FORMAT = "retroboard-okr";
export const OKR_EXPORT_VERSION = 1;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Exact shape the server writes (UTC, millisecond precision). */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const uuid = z.string().regex(UUID, "Invalid id");
const instant = z.string().regex(INSTANT, "Invalid timestamp");
const finite = z.number().finite();
const planQuarter = z.string().refine(isValidPlanStart, "Invalid plan start quarter");
const quarterStr = z.string().regex(/^\d{4}-Q[1-4]$/, "Invalid quarter");

const ImportPerson = z.object({
  id: uuid,
  name: z.string().min(1).max(LIMITS.personName),
  role: z.string().max(LIMITS.personRole),
});

const ImportKeyResult = z.object({
  id: uuid,
  title: z.string().min(1).max(LIMITS.krTitle),
  ownerId: uuid.nullable(),
  due: quarterStr,
  start: finite,
  target: finite,
  current: finite,
  unit: z.string().max(LIMITS.unit),
  interimTargets: z
    .array(z.object({ quarter: quarterStr, value: finite }))
    .max(LIMITS.maxInterimTargets),
  valueEntries: z.array(z.object({ at: instant, value: finite })).max(100_000),
});

const ImportCheckIn = z.object({
  id: uuid,
  at: instant,
  trafficLight: z.enum(TRAFFIC_LIGHTS),
  comment: z.string().max(LIMITS.comment),
  author: z.string().min(1).max(200),
});

const ImportObjective = z.object({
  id: uuid,
  code: z.string().max(LIMITS.code),
  title: z.string().min(1).max(LIMITS.objectiveTitle),
  area: z.string().max(LIMITS.area),
  trafficLight: z.enum(TRAFFIC_LIGHTS),
  createdAt: instant,
  version: z.number().int().min(1),
  keyResults: z.array(ImportKeyResult).max(LIMITS.maxKeyResults),
  checkIns: z.array(ImportCheckIn).max(10_000),
});

/** A plan file as written by the export endpoint. Unknown fields (e.g. exportedAt) are ignored. */
export const OkrImportFile = z
  .object({
    format: z.literal(OKR_EXPORT_FORMAT),
    version: z.literal(OKR_EXPORT_VERSION),
    planStart: planQuarter,
    people: z.array(ImportPerson).max(1000),
    objectives: z.array(ImportObjective).max(1000),
  })
  .superRefine((f, ctx) => {
    const seen = new Set<string>();
    const unique = (id: string, path: (string | number)[]) => {
      if (seen.has(id)) ctx.addIssue({ code: "custom", message: `Duplicate id ${id}`, path });
      seen.add(id);
    };
    const people = new Set<string>();
    f.people.forEach((p, i) => {
      unique(p.id, ["people", i, "id"]);
      people.add(p.id);
    });
    f.objectives.forEach((o, oi) => {
      unique(o.id, ["objectives", oi, "id"]);
      o.keyResults.forEach((k, ki) => {
        unique(k.id, ["objectives", oi, "keyResults", ki, "id"]);
        if (k.ownerId && !people.has(k.ownerId))
          ctx.addIssue({
            code: "custom",
            message: "A key result refers to an unknown owner",
            path: ["objectives", oi, "keyResults", ki, "ownerId"],
          });
      });
      o.checkIns.forEach((c, ci) => unique(c.id, ["objectives", oi, "checkIns", ci, "id"]));
    });
  });
export type OkrImportFile = z.infer<typeof OkrImportFile>;
