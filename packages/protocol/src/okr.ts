import { z } from "zod";
import type { OkrSnapshot } from "@retroboard/okr-domain";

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
