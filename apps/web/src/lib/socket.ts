"use client";
import { useState } from "react";
import type { BoardView } from "@retroboard/domain";
import type { ClientMessage, ServerMessage } from "@retroboard/protocol";
import { useRequestSocket } from "./request-socket";

export type Status = "connecting" | "open" | "reconnecting" | "notfound";

export interface Sender {
  (msg: ClientMessage): Promise<{ issue?: { number: number; url: string; title: string } }>;
}

/** Board view kept in sync over a WebSocket (SPEC §10). */
export function useBoardSocket(boardId: string, identity: string) {
  const [view, setView] = useState<BoardView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [missingBoard, setMissingBoard] = useState<string | null>(null);
  /** Local clock reading when the latest state arrived, for the discussion timer. */
  const [receivedAt, setReceivedAt] = useState(0);
  const socket = useRequestSocket<ClientMessage, ServerMessage>({
    path: `/ws/boards/${encodeURIComponent(boardId)}`,
    identity,
    onMessage: (msg) => {
      if (msg.type === "state") {
        setView(msg.view);
        setReceivedAt(Date.now());
      } else if (msg.type === "error") setError(msg.message);
    },
    onClose: (code) => {
      if (code !== 4404) return false;
      setMissingBoard(boardId);
      return true;
    },
  });
  const send: Sender = socket.send;
  const status: Status = missingBoard === boardId ? "notfound" : socket.status;

  return { view, status, error, clearError: () => setError(null), receivedAt, send };
}
