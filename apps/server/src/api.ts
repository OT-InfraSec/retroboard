import type { IncomingMessage, ServerResponse } from "node:http";
import {
  createBoard,
  pickSurprise,
  searchBoards,
  sortBoards,
  SURPRISE_ID,
  TEMPLATES,
} from "@retroboard/domain";
import { CreateBoardRequest, SetNameRequest } from "@retroboard/protocol";
import type { Config } from "./config";
import type { BoardRepo } from "./db/repo";
import { nameCookie, type SessionInfo } from "./session";
import {
  MAX_OKR_IMPORT_BYTES,
  OKR_EXPORT_FORMAT,
  OKR_EXPORT_VERSION,
  OkrImportFile,
} from "@retroboard/protocol";
import type { OkrSnapshot } from "@retroboard/okr-domain";
import type { OkrRepo, OkrResult } from "./db/okr-repo";

export interface ApiDeps {
  config: Pick<Config, "publicBaseUrl">;
  repo: BoardRepo;
  okr: {
    repo: Pick<OkrRepo, "snapshot">;
    importSnapshot: (snapshot: OkrSnapshot) => Promise<OkrResult<null>>;
  };
  now?: () => number;
  newId?: () => string;
}

const MAX_BODY = 4096;
/** How many of the newest boards' templates "Surprise me" avoids. */
const SURPRISE_AVOIDS = 4;

function sendJson(res: ServerResponse, status: number, body: unknown, cookies: string[] = []) {
  const existing = res.getHeader("Set-Cookie");
  const all = [
    ...(Array.isArray(existing) ? existing : existing ? [String(existing)] : []),
    ...cookies,
  ];
  if (all.length) res.setHeader("Set-Cookie", all);
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage, maxBytes = MAX_BODY): Promise<unknown> {
  if (!req.headers["content-type"]?.startsWith("application/json")) throw new Error("content-type");
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > maxBytes) throw new Error("too large");
    chunks.push(chunk as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

/** Returns true when the request was handled. */
export async function handleApi(
  req: IncomingMessage,
  res: ServerResponse,
  session: SessionInfo,
  deps: ApiDeps,
): Promise<boolean> {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (!url.pathname.startsWith("/api/")) return false;
  const now = deps.now ?? Date.now;
  const newId = deps.newId ?? (() => crypto.randomUUID());
  const secure = deps.config.publicBaseUrl.startsWith("https:");
  const route = `${req.method} ${url.pathname}`;

  try {
    switch (route) {
      case "GET /api/me":
        sendJson(res, 200, { name: session.name });
        return true;

      case "PUT /api/me": {
        const body = SetNameRequest.safeParse(await readJson(req));
        if (!body.success) return (sendJson(res, 400, { error: "Name is required" }), true);
        sendJson(res, 200, { name: body.data.name }, [nameCookie(body.data.name, secure)]);
        return true;
      }

      case "GET /api/okr/export": {
        const snapshot = await deps.okr.repo.snapshot();
        const today = new Date(now()).toISOString().slice(0, 10);
        const body = JSON.stringify({
          format: OKR_EXPORT_FORMAT,
          version: OKR_EXPORT_VERSION,
          exportedAt: new Date(now()).toISOString(),
          ...snapshot,
        });
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="retroboard-okr-${today}.json"`,
          "Cache-Control": "no-store",
        });
        res.end(body);
        return true;
      }

      case "POST /api/okr/import": {
        let raw: unknown;
        try {
          raw = await readJson(req, MAX_OKR_IMPORT_BYTES);
        } catch (err) {
          if (err instanceof Error && err.message === "too large")
            return (sendJson(res, 413, { error: "The file is too large (max 5 MB)." }), true);
          throw err;
        }
        const parsed = OkrImportFile.safeParse(raw);
        if (!parsed.success) {
          const issue = parsed.error.issues[0];
          const where = issue?.path.length ? ` (${issue.path.join(".")})` : "";
          return (
            sendJson(res, 400, {
              error: `Not a valid Goals & Progress file${where}: ${issue?.message ?? "unknown problem"}.`,
            }),
            true
          );
        }
        const { planStart, people, objectives } = parsed.data;
        const snapshot: OkrSnapshot = { planStart, people, objectives };
        const result = await deps.okr.importSnapshot(snapshot);
        if (!result.ok) return (sendJson(res, 400, { error: result.error }), true);
        sendJson(res, 200, { people: people.length, objectives: objectives.length });
        return true;
      }

      case "GET /api/meta":
        sendJson(res, 200, {
          templates: TEMPLATES,
        });
        return true;

      case "GET /api/boards": {
        const boards = sortBoards(
          searchBoards(await deps.repo.listSummaries(), url.searchParams.get("q") ?? ""),
        );
        sendJson(res, 200, { boards });
        return true;
      }

      case "POST /api/boards": {
        const body = CreateBoardRequest.safeParse(await readJson(req));
        if (!body.success) return (sendJson(res, 400, { error: "Invalid request" }), true);
        const templateId =
          body.data.templateId === SURPRISE_ID
            ? pickSurprise(await deps.repo.recentTemplateIds(SURPRISE_AVOIDS), Math.random).id
            : body.data.templateId;
        const created = createBoard(
          { ...body.data, templateId, ownerSessionId: session.sessionId },
          { now: now(), newId },
        );
        if (!created.ok) return (sendJson(res, 400, { error: created.error.message }), true);
        await deps.repo.save(created.value);
        sendJson(res, 201, { id: created.value.id });
        return true;
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    if (message === "content-type" || message === "too large" || err instanceof SyntaxError)
      return (sendJson(res, 400, { error: "Bad request" }), true);
    console.error("api error", err);
    sendJson(res, 500, { error: "Internal error" });
    return true;
  }
  sendJson(res, 404, { error: "Not found" });
  return true;
}
