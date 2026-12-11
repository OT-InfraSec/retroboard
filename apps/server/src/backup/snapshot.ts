import type { Board, BoardSummary } from "@retroboard/domain";
import type { OkrSnapshot } from "@retroboard/okr-domain";

export const BACKUP_FORMAT = "retroboard-backup";
export const BACKUP_VERSION = 1;

export interface BackupPayload {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  createdAt: string;
  boards: Board[];
  okr: OkrSnapshot;
}

export interface BackupSources {
  boards: { listSummaries(): Promise<BoardSummary[]>; load(id: string): Promise<Board | null> };
  okr: { snapshot(): Promise<OkrSnapshot> };
}

/** Reads every board and the OKR plan into one payload. Boards deleted mid-run are skipped. */
export async function buildBackup(sources: BackupSources, now: Date): Promise<BackupPayload> {
  const summaries = await sources.boards.listSummaries();
  const boards = (await Promise.all(summaries.map((s) => sources.boards.load(s.id)))).filter(
    (b): b is Board => b !== null,
  );
  const okr = await sources.okr.snapshot();
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: now.toISOString(),
    boards,
    okr,
  };
}
