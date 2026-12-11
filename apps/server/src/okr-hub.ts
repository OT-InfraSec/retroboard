import type { OkrClientMessage, OkrErrorCode, OkrServerMessage } from "@retroboard/protocol";
import { OkrClientEnvelope } from "@retroboard/protocol";
import type { OkrSnapshot } from "@retroboard/okr-domain";
import type { OkrRepo, OkrResult } from "./db/okr-repo";
import type { Socket } from "./hub";

export interface OkrConn {
  socket: Socket;
  sessionId: string;
  /** Display name of the session when the socket was opened; null if none was set yet. */
  name: string | null;
  tokens: number;
  refilledAt: number;
}

const BURST = 20;
const REFILL_PER_SEC = 5;

/** Realtime gateway for the OKR module: one shared plan, full-snapshot broadcasts. */
export class OkrHub {
  private conns = new Set<OkrConn>();
  private queue: Promise<unknown> = Promise.resolve();
  private now: () => number;

  constructor(
    private deps: { repo: OkrRepo; now?: () => number; log?: (m: string, e?: unknown) => void },
  ) {
    this.now = deps.now ?? Date.now;
  }

  private log(m: string, e?: unknown) {
    (this.deps.log ?? console.error)(m, e);
  }

  private run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private send(conn: OkrConn, msg: OkrServerMessage) {
    try {
      conn.socket.send(JSON.stringify(msg));
    } catch {
      /* socket already closing */
    }
  }

  private async sendState(targets: Iterable<OkrConn>) {
    const snapshot = await this.deps.repo.snapshot();
    const msg: OkrServerMessage = { type: "okrState", snapshot, serverTime: this.now() };
    for (const c of targets) this.send(c, msg);
  }

  async connect(sessionId: string, name: string | null, socket: Socket): Promise<OkrConn> {
    const conn: OkrConn = { socket, sessionId, name, tokens: BURST, refilledAt: this.now() };
    this.conns.add(conn);
    await this.run(async () => {
      try {
        await this.sendState([conn]);
      } catch (err) {
        this.log("failed to load OKR data", err);
        socket.close(1011, "Could not load data");
      }
    });
    return conn;
  }

  disconnect(conn: OkrConn) {
    this.conns.delete(conn);
  }

  /** Replaces the whole plan (used by the JSON import) and broadcasts the result to everyone. */
  importSnapshot(snapshot: OkrSnapshot): Promise<OkrResult<null>> {
    return this.run(async () => {
      const result = await this.deps.repo.replaceSnapshot(snapshot);
      if (result.ok)
        await this.sendState(this.conns).catch((e) => this.log("failed to broadcast OKR state", e));
      return result;
    });
  }

  async handleMessage(conn: OkrConn, raw: string): Promise<void> {
    const now = this.now();
    conn.tokens = Math.min(BURST, conn.tokens + ((now - conn.refilledAt) / 1000) * REFILL_PER_SEC);
    conn.refilledAt = now;
    const fail = (code: OkrErrorCode, message: string, requestId?: string) =>
      this.send(conn, { type: "error", code, message, requestId });
    if (conn.tokens < 1) return fail("rateLimited", "Too many requests");
    conn.tokens -= 1;

    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return fail("badMessage", "Invalid message");
    }
    const parsed = OkrClientEnvelope.safeParse(json);
    if (!parsed.success) {
      const rid = (json as { requestId?: unknown } | null)?.requestId;
      return fail("badMessage", "Invalid message", typeof rid === "string" ? rid : undefined);
    }
    const { requestId, ...msg } = parsed.data as { requestId?: string } & OkrClientMessage;

    await this.run(async () => {
      let result: OkrResult<Record<string, unknown> | null>;
      try {
        result = await this.execute(conn, msg);
      } catch (err) {
        this.log("OKR command failed", err);
        return fail("internal", "Could not save your change", requestId);
      }
      if (!result.ok) {
        fail(result.code, result.error, requestId);
        // The client acted on stale data: resync it.
        if (result.code === "conflict" || result.code === "notFound")
          await this.sendState([conn]).catch((e) => this.log("resync failed", e));
        return;
      }
      try {
        await this.sendState(this.conns);
      } catch (err) {
        this.log("failed to broadcast OKR state", err);
      }
      this.send(conn, { type: "ok", requestId, ...(result.value ?? {}) });
    });
  }

  private async execute(
    conn: OkrConn,
    msg: OkrClientMessage,
  ): Promise<OkrResult<Record<string, unknown> | null>> {
    const repo = this.deps.repo;
    switch (msg.type) {
      case "savePerson":
        return repo.savePerson(msg.id, { name: msg.name, role: msg.role });
      case "deletePerson":
        return repo.deletePerson(msg.id);
      case "saveObjective": {
        if (msg.id !== undefined && msg.version === undefined)
          return { ok: false, code: "invalid", error: "Missing version." };
        const input = {
          code: msg.code,
          title: msg.title,
          area: msg.area,
          keyResults: msg.keyResults,
        };
        return repo.saveObjective(msg.id, input, msg.version);
      }
      case "deleteObjective":
        return repo.deleteObjective(msg.id);
      case "postCheckIn": {
        if (!conn.name)
          return { ok: false, code: "nameRequired", error: "Please enter your name first." };
        return repo.postCheckIn(
          msg.objectiveId,
          { values: msg.values, trafficLight: msg.trafficLight, comment: msg.comment },
          conn.name,
        );
      }
      case "setPlanStart":
        return repo.setPlanStart(msg.planStart);
    }
  }
}
