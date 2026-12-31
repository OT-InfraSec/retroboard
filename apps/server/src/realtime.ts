import type { Socket } from "./hub";

const BURST = 20;
const REFILL_PER_SEC = 5;

export interface RateLimited {
  tokens: number;
  refilledAt: number;
}

export const newBucket = (now: number): RateLimited => ({ tokens: BURST, refilledAt: now });

/** Token bucket per connection; false when the message must be rejected. */
export function takeToken(bucket: RateLimited, now: number): boolean {
  bucket.tokens = Math.min(
    BURST,
    bucket.tokens + ((now - bucket.refilledAt) / 1000) * REFILL_PER_SEC,
  );
  bucket.refilledAt = now;
  if (bucket.tokens < 1) return false;
  bucket.tokens -= 1;
  return true;
}

/** Lets a rejected request still be answered by id, so the client does not wait forever. */
export function requestIdOf(json: unknown): string | undefined {
  const id = (json as { requestId?: unknown } | null)?.requestId;
  return typeof id === "string" && id.length <= 64 ? id : undefined;
}

export function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

export interface Queue {
  queue: Promise<unknown>;
}

/** Runs fn after all earlier work on this queue; errors never break the queue. */
export function enqueue<T>(target: Queue, fn: () => Promise<T>): Promise<T> {
  const next = target.queue.then(fn, fn);
  target.queue = next.catch(() => undefined);
  return next;
}

export function sendJson(socket: Socket, message: unknown) {
  try {
    socket.send(JSON.stringify(message));
  } catch {
    /* socket already closing */
  }
}

export interface SharedConn extends RateLimited {
  socket: Socket;
  sessionId: string;
}

export type CommandResult =
  { ok: true; value: object | null } | { ok: false; code: string; error: string };

interface Envelope {
  safeParse(json: unknown): { success: boolean; data?: unknown };
}

/**
 * Gateway for data every connection sees in full: commands run one at a time and each success
 * is followed by a broadcast of the whole state.
 */
export abstract class SharedStateHub<Conn extends SharedConn, Message> {
  private conns = new Set<Conn>();
  private work: Queue = { queue: Promise.resolve() };
  protected now: () => number;

  constructor(
    private label: string,
    private envelope: Envelope,
    now?: () => number,
    private logger: (message: string, error?: unknown) => void = console.error,
  ) {
    this.now = now ?? Date.now;
  }

  protected abstract stateMessage(): Promise<object>;
  protected abstract execute(conn: Conn, message: Message): Promise<CommandResult>;

  protected run<T>(fn: () => Promise<T>): Promise<T> {
    return enqueue(this.work, fn);
  }

  private async sendState(targets: Iterable<Conn>) {
    const message = await this.stateMessage();
    for (const conn of targets) sendJson(conn.socket, message);
  }

  protected async broadcast() {
    await this.sendState(this.conns).catch((error) =>
      this.logger(`failed to broadcast ${this.label}`, error),
    );
  }

  protected async register(conn: Conn): Promise<Conn> {
    this.conns.add(conn);
    await this.run(async () => {
      try {
        await this.sendState([conn]);
      } catch (error) {
        this.logger(`failed to load ${this.label}`, error);
        conn.socket.close(1011, "Could not load data");
      }
    });
    return conn;
  }

  disconnect(conn: Conn) {
    this.conns.delete(conn);
  }

  async handleMessage(conn: Conn, raw: string): Promise<void> {
    const fail = (code: string, message: string, requestId?: string) =>
      sendJson(conn.socket, { type: "error", code, message, requestId });
    const json = parseJson(raw);
    if (!takeToken(conn, this.now()))
      return fail("rateLimited", "Too many requests", requestIdOf(json));
    const parsed = this.envelope.safeParse(json);
    if (!parsed.success) return fail("badMessage", "Invalid message", requestIdOf(json));
    const { requestId, ...message } = parsed.data as { requestId?: string };

    await this.run(async () => {
      let result: CommandResult;
      try {
        result = await this.execute(conn, message as Message);
      } catch (error) {
        this.logger(`${this.label} command failed`, error);
        return fail("internal", "Could not save your change", requestId);
      }
      if (!result.ok) {
        fail(result.code, result.error, requestId);
        // The client acted on stale data: resync it.
        if (result.code === "conflict" || result.code === "notFound")
          await this.sendState([conn]).catch((error) => this.logger("resync failed", error));
        return;
      }
      await this.broadcast();
      sendJson(conn.socket, { type: "ok", requestId, ...(result.value ?? {}) });
    });
  }
}
