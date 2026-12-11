import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer } from "ws";
import { MAX_MESSAGE_BYTES, MAX_OKR_MESSAGE_BYTES } from "@retroboard/protocol";
import { handleApi } from "./api";
import { authCookie, checkAuthCookie, checkBasicAuth, FailureLimiter, sameOrigin } from "./auth";
import type { Config } from "./config";
import type { OkrRepo } from "./db/okr-repo";
import type { BoardRepo } from "./db/repo";
import type { GithubClient } from "./github";
import { Hub } from "./hub";
import { OkrHub } from "./okr-hub";
import { newSession, readSession, sessionCookie, type SessionInfo } from "./session";

export interface AppDeps {
  config: Config;
  repo: BoardRepo;
  okrRepo: OkrRepo;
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
  close(): void;
}

const WS_PATH = /^\/ws\/boards\/([\w-]{1,100})$/;
const OKR_WS_PATH = "/ws/okr";

export function createApp(deps: AppDeps): App {
  const { config } = deps;
  const hub = new Hub({
    repo: deps.repo,
    github: deps.github,
    publicBaseUrl: config.publicBaseUrl,
    now: deps.now,
  });
  const okrHub = new OkrHub({ repo: deps.okrRepo, now: deps.now });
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

  server.on("upgrade", (req, socket, head) => {
    const pathname = new URL(req.url ?? "/", "http://localhost").pathname;
    const match = WS_PATH.exec(pathname);
    const isOkr = pathname === OKR_WS_PATH;
    if (!match && !isOkr) {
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
    const session = readSession(req);
    if (isOkr) {
      // Viewing OKRs needs no display name; it is only required to post a check-in.
      if (!session) return reject("401 Unauthorized");
      return okrWss.handleUpgrade(req, socket, head, (ws) => {
        let conn: Awaited<ReturnType<OkrHub["connect"]>> | null = null;
        let closed = false;
        let chain: Promise<unknown> = okrHub
          .connect(session.sessionId, session.name, {
            send: (d) => ws.send(d),
            close: (c, r) => ws.close(c, r),
          })
          .then((c) => {
            conn = c;
            if (closed) okrHub.disconnect(c);
          });
        ws.on("message", (data) => {
          const raw = data.toString();
          chain = chain
            .then(() => conn && okrHub.handleMessage(conn, raw))
            .catch((e) => console.error(e));
        });
        ws.on("close", () => {
          closed = true;
          if (conn) okrHub.disconnect(conn);
        });
        ws.on("error", () => ws.terminate());
      });
    }
    if (!session?.name) return reject("401 Unauthorized");

    const boardId = match![1]!;
    wss.handleUpgrade(req, socket, head, (ws) => {
      let conn: Awaited<ReturnType<Hub["connect"]>> = null;
      let closed = false;
      // Messages that arrive while the connection is being registered are queued in order.
      let chain: Promise<unknown> = hub
        .connect(boardId, session.sessionId, session.name!, {
          send: (d) => ws.send(d),
          close: (c, r) => ws.close(c, r),
        })
        .then((c) => {
          conn = c;
          if (closed && c) return hub.disconnect(boardId, c);
        });
      ws.on("message", (data) => {
        const raw = data.toString();
        chain = chain
          .then(() => conn && hub.handleMessage(boardId, conn, raw))
          .catch((e) => console.error(e));
      });
      ws.on("close", () => {
        closed = true;
        chain = chain
          .then(() => conn && hub.disconnect(boardId, conn))
          .catch((e) => console.error(e));
      });
      ws.on("error", () => ws.terminate());
    });
  });

  const sweeper = setInterval(() => void hub.sweep().catch((e) => console.error(e)), 30_000);
  sweeper.unref();

  return {
    server,
    hub,
    okrHub,
    close() {
      clearInterval(sweeper);
      wss.clients.forEach((c) => c.terminate());
      okrWss.clients.forEach((c) => c.terminate());
      server.close();
    },
  };
}
