import { z } from "zod";
import {
  CRAZY_IDEA_CHARSET_HINT,
  CRAZY_IDEA_FIELDS,
  CRAZY_IDEA_STATUSES,
  hasOnlyAllowedCharacters,
  MAX_CRAZY_IDEA_TEXT_LENGTH,
  normalizeCrazyIdeaText,
  type CrazyIdea,
} from "@retroboard/domain";

/** Fits an update of all three text fields at full length, at up to 3 bytes per character. */
export const MAX_CRAZY_IDEAS_MESSAGE_BYTES = 24 * 1024;

const id = z.string().min(1).max(100);
const text = z.string().transform(normalizeCrazyIdeaText);
const allowed = (schema: z.ZodString) =>
  text.pipe(
    schema
      .max(MAX_CRAZY_IDEA_TEXT_LENGTH)
      .refine(hasOnlyAllowedCharacters, CRAZY_IDEA_CHARSET_HINT),
  );
const ideaText = allowed(z.string().trim().min(1));
const longText = allowed(z.string());
const hash = z.string().length(16);

/** Author names and session ids are supplied by the server, never by the client. */
export const CrazyIdeasClientMessage = z.discriminatedUnion("type", [
  z.object({ type: z.literal("create"), ideaText }),
  z
    .object({
      type: z.literal("update"),
      id,
      ideaText: ideaText.optional(),
      status: z.enum(CRAZY_IDEA_STATUSES).optional(),
      outcome: longText.optional(),
      notes: longText.optional(),
      /** Hash (`crazyIdeaHash`) of the value each patched field had when editing began. */
      base: z.object({
        ideaText: hash.optional(),
        status: hash.optional(),
        outcome: hash.optional(),
        notes: hash.optional(),
      }),
    })
    .refine((value) => CRAZY_IDEA_FIELDS.some((field) => value[field] !== undefined), {
      message: "At least one field must be updated",
    })
    .refine(
      (value) =>
        CRAZY_IDEA_FIELDS.every(
          (field) => value[field] === undefined || value.base[field] !== undefined,
        ),
      { message: "Every updated field needs the hash of its original value" },
    ),
  z.object({ type: z.literal("select"), id }),
  z.object({ type: z.literal("deselect"), id }),
  z.object({ type: z.literal("archive"), id }),
  z.object({ type: z.literal("restore"), id }),
]);
export type CrazyIdeasClientMessage = z.infer<typeof CrazyIdeasClientMessage>;

export const CrazyIdeasClientEnvelope = z
  .object({ requestId: z.string().max(64).optional() })
  .and(CrazyIdeasClientMessage);

export type CrazyIdeasErrorCode =
  "invalid" | "notFound" | "conflict" | "nameRequired" | "rateLimited" | "badMessage" | "internal";

export type CrazyIdeasServerMessage =
  | { type: "crazyIdeasState"; ideas: CrazyIdea[]; serverTime: number }
  | { type: "ok"; requestId?: string; id?: string }
  | {
      type: "error";
      code: CrazyIdeasErrorCode;
      message: string;
      requestId?: string;
    };
