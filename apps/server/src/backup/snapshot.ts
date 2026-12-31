import type { Board, BoardSummary, CrazyIdea } from "@retroboard/domain";
import type { OkrSnapshot } from "@retroboard/okr-domain";

export const BACKUP_FORMAT = "retroboard-backup";
export const BACKUP_VERSION = 2;

export interface BackupPayload {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  createdAt: string;
  boards: Board[];
  okr: OkrSnapshot;
  crazyIdeas: CrazyIdea[];
}

export interface BackupSources {
  boards: { listSummaries(): Promise<BoardSummary[]>; load(id: string): Promise<Board | null> };
  okr: { snapshot(): Promise<OkrSnapshot> };
  crazyIdeas: { list(): Promise<CrazyIdea[]> };
}

/** Reads every board, the OKR plan, and all crazy ideas into one payload. */
export async function buildBackup(sources: BackupSources, now: Date): Promise<BackupPayload> {
  const [summaries, okr, crazyIdeas] = await Promise.all([
    sources.boards.listSummaries(),
    sources.okr.snapshot(),
    sources.crazyIdeas.list(),
  ]);
  const boards = (await Promise.all(summaries.map((s) => sources.boards.load(s.id)))).filter(
    (b): b is Board => b !== null,
  );
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: now.toISOString(),
    boards,
    okr,
    crazyIdeas,
  };
}
