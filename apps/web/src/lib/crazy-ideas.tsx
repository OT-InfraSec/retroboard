"use client";
import { createContext, useContext, useState, type ReactNode } from "react";
import { BOARD_ID_PATTERN, type CrazyIdea } from "@retroboard/domain";
import type { CrazyIdeasClientMessage, CrazyIdeasServerMessage } from "@retroboard/protocol";
import { usePathname } from "next/navigation";
import { useOptionalName } from "./me";
import { useRequestSocket } from "./request-socket";

const BOARD_PAGE = new RegExp(`^/boards/(${BOARD_ID_PATTERN})$`);

function useCrazyIdeasSocket(identity: string, retroId: string | null) {
  const [ideas, setIdeas] = useState<CrazyIdea[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const socket = useRequestSocket<CrazyIdeasClientMessage, CrazyIdeasServerMessage>({
    path: retroId ? `/ws/crazy-ideas?retroId=${encodeURIComponent(retroId)}` : "/ws/crazy-ideas",
    identity,
    onMessage: (message) => {
      if (message.type === "crazyIdeasState") setIdeas(message.ideas);
      else if (message.type === "error") setError(message.message);
    },
  });
  return { ...socket, ideas, error, clearError: () => setError(null) };
}

const CrazyIdeasContext = createContext<ReturnType<typeof useCrazyIdeasSocket> | null>(null);
export const useCrazyIdeas = () => useContext(CrazyIdeasContext)!;

/** One socket and one shared snapshot for the landing page and all retro pages. */
export function CrazyIdeasProvider({ children }: { children: ReactNode }) {
  const { name } = useOptionalName();
  const pathname = usePathname();
  const retroId = pathname?.match(BOARD_PAGE)?.[1] ?? null;
  const socket = useCrazyIdeasSocket(name ?? "", retroId);
  return <CrazyIdeasContext.Provider value={socket}>{children}</CrazyIdeasContext.Provider>;
}
