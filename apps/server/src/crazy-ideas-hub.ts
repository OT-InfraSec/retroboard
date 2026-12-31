import { CrazyIdeasClientEnvelope, type CrazyIdeasClientMessage } from "@retroboard/protocol";
import type { CrazyIdeasRepo } from "./db/crazy-ideas-repo";
import type { Socket } from "./hub";
import { newBucket, SharedStateHub, type CommandResult, type SharedConn } from "./realtime";

export interface CrazyIdeasConn extends SharedConn {
  /** Display name captured when the socket opened; null until the session has a name. */
  name: string | null;
  /** Retro route associated with this socket; null on the landing page. */
  retroId: string | null;
}

/** Global realtime gateway for the instance-wide crazy-ideas list. */
export class CrazyIdeasHub extends SharedStateHub<CrazyIdeasConn, CrazyIdeasClientMessage> {
  private repo: CrazyIdeasRepo;

  constructor(deps: {
    repo: CrazyIdeasRepo;
    now?: () => number;
    log?: (message: string, error?: unknown) => void;
  }) {
    super("crazy ideas", CrazyIdeasClientEnvelope, deps.now, deps.log);
    this.repo = deps.repo;
  }

  connect(sessionId: string, name: string | null, retroId: string | null, socket: Socket) {
    return this.register({ socket, sessionId, name, retroId, ...newBucket(this.now()) });
  }

  protected async stateMessage() {
    return { type: "crazyIdeasState", ideas: await this.repo.list(), serverTime: this.now() };
  }

  protected async execute(
    conn: CrazyIdeasConn,
    message: CrazyIdeasClientMessage,
  ): Promise<CommandResult> {
    const result = await this.apply(conn, message);
    return result.ok ? { ok: true, value: { id: result.value.id } } : result;
  }

  private async apply(conn: CrazyIdeasConn, message: CrazyIdeasClientMessage) {
    switch (message.type) {
      case "create":
        if (!conn.name?.trim())
          return {
            ok: false as const,
            code: "nameRequired",
            error: "Please enter your name first.",
          };
        return this.repo.create({ ideaText: message.ideaText, author: conn.name });
      case "update": {
        const { id, base, ideaText, status, outcome, notes } = message;
        return this.repo.update(id, { ideaText, status, outcome, notes }, base);
      }
      case "select":
        return this.repo.setSelected(message.id, true, conn.retroId);
      case "deselect":
        return this.repo.setSelected(message.id, false, null);
      case "archive":
        return this.repo.setArchived(message.id, true);
      case "restore":
        return this.repo.setArchived(message.id, false);
    }
  }
}
