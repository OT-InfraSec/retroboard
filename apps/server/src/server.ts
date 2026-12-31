import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import {
  MAX_CRAZY_IDEAS_MESSAGE_BYTES,
  MAX_MESSAGE_BYTES,
  MAX_OKR_MESSAGE_BYTES,
} from "@retroboard/protocol";
import { BOARD_ID_PATTERN, isBoardId } from "@retroboard/domain";
import { handleApi } from "./api";
import { authCookie, checkAuthCookie, checkBasicAuth, FailureLimiter, sameOrigin } from "./auth";
import type { Config } from "./config";
import { CrazyIdeasHub } from "./crazy-ideas-hub";
import type { CrazyIdeasRepo } from "./db/crazy-ideas-repo";
import type { OkrRepo } from "./db/okr-repo";
import type { BoardRepo } from "./db/repo";
import type { GithubClient } from "./github";
import { Hub, type Socket } from "./hub";
import { OkrHub } from "./okr-hub";
import { newSession, readSession, sessionCookie, type SessionInfo } from "./session";

export interface AppDeps {
  config: Config;
  repo: BoardRepo;
  okrRepo: OkrRepo;
  crazyIdeasRepo: CrazyIdeasRepo;
  github: GithubClient;
  /** Next.js request handler (or a stub in tests). */
  uiHandler: (req: IncomingMessage, res: ServerResponse) => unknown;
  /** Passes unmatched upgrade requests (e.g. Next dev HMR) through. */
  uiUpgrade?: (req: IncomingMessage, socket: Duplex, head: Buffer) => void;
  now?: () => number;
}

export interface App {
  server: Server;
  hub: Hub;
  okrHub: OkrHub;
  crazyIdeasHub: CrazyIdeasHub;
  close(): void;
}

const WS_PATH = new RegExp(`^/ws/boards/(${BOARD_ID_PATTERN})$`);
const OKR_WS_PATH = "/ws/okr";
const CRAZY_IDEAS_WS_PATH = "/ws/crazy-ideas";

/**
 * Connects a WebSocket to a hub. Messages that arrive while the connection is still being
 * registered are queued, and the disconnect runs after them.
 */
function bindSocket<Conn>(
  ws: WebSocket,
  hub: {
    connect(socket: Socket): Promise<Conn | null>;
    message(conn: Conn, raw: string): Promise<void>;
    disconnect(conn: Conn): unknown;
  },
) {
  let conn: Conn | null = null;
  let chain: Promise<unknown> = hub
    .connect({ send: (d) => ws.send(d), close: (c, r) => ws.close(c, r) })
    .then((c) => (conn = c));
  const after = (step: (conn: Conn) => unknown) => {
    chain = chain.then(() => conn && step(conn)).catch((e) => console.error(e));
  };
  ws.on("message", (data) => {
    const raw = data.toString();
    after((c) => hub.message(c, raw));
  });
  ws.on("close", () => after((c) => hub.disconnect(c)));
  ws.on("error", () => ws.terminate());
}

export function createApp(deps: AppDeps): App {
  const { config } = deps;
  const hub = new Hub({
    repo: deps.repo,
    github: deps.github,
    publicBaseUrl: config.publicBaseUrl,
    now: deps.now,
  });
  const okrHub = new OkrHub({ repo: deps.okrRepo, now: deps.now });
  const crazyIdeasHub = new CrazyIdeasHub({ repo: deps.crazyIdeasRepo, now: deps.now });
  const secure = config.publicBaseUrl.startsWith("https:");
  const limiter = new FailureLimiter();
  const unauthorized = (res: ServerResponse) => {
    res.writeHead(401, { "WWW-Authenticate": 'Basic realm="Retroboard", charset="UTF-8"' });
    res.end("Authentication required");
  };
  /** 200 = ok, 401 = bad/missing credentials, 429 = too many failures. */
  const authenticate = (req: IncomingMessage): 200 | 401 | 429 => {
    const key = req.socket.remoteAddress ?? "";
    if (limiter.blocked(key)) return 429;
    if (checkBasicAuth(req.headers.authorization, config.basicAuthPassword)) return 200;
    // A browser's first request carries no credentials; only count real wrong guesses.
    if (req.headers.authorization) limiter.recordFailure(key);
    return 401;
  };

  const server = createServer(async (req, res) => {
    // Unauthenticated, information-free liveness probe for Docker.
    if (req.url === "/healthz") {
      res.writeHead(200, { "Content-Type": "text/plain" });
      return void res.end("ok");
    }
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "same-origin");
    const auth = authenticate(req);
    if (auth === 429) {
      res.writeHead(429, { "Retry-After": "60" });
      return void res.end("Too many attempts");
    }
    if (auth !== 200) return unauthorized(res);

    const method = req.method ?? "GET";
    if (method !== "GET" && method !== "HEAD" && !sameOrigin(req)) {
      res.writeHead(403);
      return void res.end("Forbidden");
    }

    const session: SessionInfo = readSession(req) ?? newSession();
    const cookies = [authCookie(config.basicAuthPassword, secure)];
    if (session.isNew) cookies.push(sessionCookie(session.sessionId, secure));
    res.setHeader("Set-Cookie", cookies);

    try {
      const apiDeps = {
        config,
        repo: deps.repo,
        okr: {
          repo: deps.okrRepo,
          importSnapshot: (snapshot: Parameters<OkrHub["importSnapshot"]>[0]) =>
            okrHub.importSnapshot(snapshot),
        },
        now: deps.now,
      };
      if (await handleApi(req, res, session, apiDeps)) return;
      await deps.uiHandler(req, res);
    } catch (err) {
      console.error("request failed", err);
      if (!res.headersSent) res.writeHead(500);
      res.end("Internal error");
    }
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
  const okrWss = new WebSocketServer({ noServer: true, maxPayload: MAX_OKR_MESSAGE_BYTES });
  const crazyIdeasWss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_CRAZY_IDEAS_MESSAGE_BYTES,
  });

  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const pathname = url.pathname;
    const match = WS_PATH.exec(pathname);
    const isOkr = pathname === OKR_WS_PATH;
    const isCrazyIdeas = pathname === CRAZY_IDEAS_WS_PATH;
    if (!match && !isOkr && !isCrazyIdeas) {
      if (deps.uiUpgrade) return deps.uiUpgrade(req, socket, head);
      return void socket.destroy();
    }
    const reject = (line: string) => {
      socket.write(`HTTP/1.1 ${line}\r\nConnection: close\r\n\r\n`);
      socket.destroy();
    };
    // Credentials come from the Basic header or, for deep-link visits, the cookie set at login.
    if (!checkAuthCookie(req.headers.cookie, config.basicAuthPassword)) {
      const auth = authenticate(req);
      if (auth === 429) return reject("429 Too Many Requests");
      if (auth !== 200) return reject("401 Unauthorized");
    }
    if (!sameOrigin(req)) return reject("403 Forbidden");
    const retroId = isCrazyIdeas ? url.searchParams.get("retroId") : null;
    if (retroId !== null && !isBoardId(retroId)) return reject("400 Bad Request");
    const session = readSession(req);
    if (isOkr) {
      // Viewing OKRs needs no display name; it is only required to post a check-in.
      if (!session) return reject("401 Unauthorized");
      return okrWss.handleUpgrade(req, socket, head, (ws) =>
        bindSocket(ws, {
          connect: (s) => okrHub.connect(session.sessionId, session.name, s),
          message: (conn, raw) => okrHub.handleMessage(conn, raw),
          disconnect: (conn) => okrHub.disconnect(conn),
        }),
      );
    }
    if (isCrazyIdeas) {
      if (!session) return reject("401 Unauthorized");
      return crazyIdeasWss.handleUpgrade(req, socket, head, (ws) =>
        bindSocket(ws, {
          connect: (s) => crazyIdeasHub.connect(session.sessionId, session.name, retroId, s),
          message: (conn, raw) => crazyIdeasHub.handleMessage(conn, raw),
          disconnect: (conn) => crazyIdeasHub.disconnect(conn),
        }),
      );
    }
    if (!session?.name) return reject("401 Unauthorized");

    const boardId = match![1]!;
    const name = session.name;
    wss.handleUpgrade(req, socket, head, (ws) =>
      bindSocket(ws, {
        connect: (s) => hub.connect(boardId, session.sessionId, name, s),
        message: (conn, raw) => hub.handleMessage(boardId, conn, raw),
        disconnect: (conn) => hub.disconnect(boardId, conn),
      }),
    );
  });

  const sweeper = setInterval(() => void hub.sweep().catch((e) => console.error(e)), 30_000);
  sweeper.unref();

  return {
    server,
    hub,
    okrHub,
    crazyIdeasHub,
    close() {
      clearInterval(sweeper);
      wss.clients.forEach((c) => c.terminate());
      okrWss.clients.forEach((c) => c.terminate());
      crazyIdeasWss.clients.forEach((c) => c.terminate());
      server.close();
    },
  };
}
