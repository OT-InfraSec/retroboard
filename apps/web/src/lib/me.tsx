"use client";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { api } from "./api";
import { NamePrompt } from "@/components/NamePrompt";

interface Me {
  name: string;
  rename: () => void;
}
const MeContext = createContext<Me | null>(null);
export const useMe = () => useContext(MeContext)!;

/** Display name for the OKR module, where a name is only needed to post a check-in. */
interface OptionalName {
  name: string | null;
  /** Saves the name on the session and resolves with the stored (trimmed) name. */
  setName: (name: string) => Promise<string>;
}
const OptionalNameContext = createContext<OptionalName | null>(null);
export const useOptionalName = () => useContext(OptionalNameContext)!;

/**
 * Asks for a display name on first visit and exposes it (SPEC §3.2). OKR pages (`/okr/*`) are
 * exempt: they never block on a name (OKR_SPEC §5).
 */
export function MeProvider({ children }: { children: ReactNode }) {
  const [name, setName] = useState<string | null | undefined>(undefined);
  const [editing, setEditing] = useState(false);
  const okrRoute = (usePathname() ?? "").startsWith("/okr");

  useEffect(() => {
    api
      .me()
      .then((m) => setName(m.name))
      .catch(() => setName(null));
  }, []);

  const rename = useCallback(() => setEditing(true), []);
  const saveName = useCallback(async (n: string) => {
    const saved = await api.setName(n);
    setName(saved.name);
    return saved.name;
  }, []);

  if (name === undefined) return <p className="center muted">Loading…</p>;
  if ((name === null && !okrRoute) || editing)
    return (
      <NamePrompt
        initial={name ?? ""}
        onCancel={name ? () => setEditing(false) : undefined}
        onSave={async (n) => {
          await saveName(n);
          setEditing(false);
        }}
      />
    );
  return (
    <OptionalNameContext.Provider value={{ name, setName: saveName }}>
      <MeContext.Provider value={{ name: name ?? "", rename }}>{children}</MeContext.Provider>
    </OptionalNameContext.Provider>
  );
}
