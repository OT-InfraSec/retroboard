import { OkrClientEnvelope, type OkrClientMessage } from "@retroboard/protocol";
import type { OkrSnapshot } from "@retroboard/okr-domain";
import type { OkrRepo, OkrResult } from "./db/okr-repo";
import type { Socket } from "./hub";
import { newBucket, SharedStateHub, type CommandResult, type SharedConn } from "./realtime";

export interface OkrConn extends SharedConn {
  /** Display name of the session when the socket was opened; null if none was set yet. */
  name: string | null;
}

/** Realtime gateway for the OKR module: one shared plan, full-snapshot broadcasts. */
export class OkrHub extends SharedStateHub<OkrConn, OkrClientMessage> {
  private repo: OkrRepo;

  constructor(deps: { repo: OkrRepo; now?: () => number; log?: (m: string, e?: unknown) => void }) {
    super("OKR data", OkrClientEnvelope, deps.now, deps.log);
    this.repo = deps.repo;
  }

  protected async stateMessage() {
    return { type: "okrState", snapshot: await this.repo.snapshot(), serverTime: this.now() };
  }

  connect(sessionId: string, name: string | null, socket: Socket) {
    return this.register({ socket, sessionId, name, ...newBucket(this.now()) });
  }

  /** Replaces the whole plan (used by the JSON import) and broadcasts the result to everyone. */
  importSnapshot(snapshot: OkrSnapshot): Promise<OkrResult<null>> {
    return this.run(async () => {
      const result = await this.repo.replaceSnapshot(snapshot);
      if (result.ok) await this.broadcast();
      return result;
    });
  }

  protected async execute(conn: OkrConn, msg: OkrClientMessage): Promise<CommandResult> {
    const repo = this.repo;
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
