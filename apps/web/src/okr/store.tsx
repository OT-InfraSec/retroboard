"use client";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  DEFAULT_PERIOD,
  normalizePeriod,
  periodOptions,
  quarterOf,
  type OkrSnapshot,
  type PeriodOption,
} from "@retroboard/okr-domain";
import type { OkrClientMessage, OkrServerMessage } from "@retroboard/protocol";
import { useOptionalName } from "@/lib/me";
import { useRequestSocket, type ConnectionStatus } from "@/lib/request-socket";

export type OkrStatus = ConnectionStatus;
type OkMessage = Extract<OkrServerMessage, { type: "ok" }>;

function useOkrSocket(identity: string) {
  const [snapshot, setSnapshot] = useState<OkrSnapshot | null>(null);
  const socket = useRequestSocket<OkrClientMessage, OkrServerMessage>({
    path: "/ws/okr",
    identity,
    onMessage: (msg) => {
      if (msg.type === "okrState") setSnapshot(msg.snapshot);
    },
  });
  return { snapshot, ...socket };
}

interface OkrContextValue {
  snapshot: OkrSnapshot | null;
  status: OkrStatus;
  send: (msg: OkrClientMessage) => Promise<OkMessage>;
  whenOpen: (identity: string) => Promise<void>;
  /** Selected Period (from `?period=`), always a valid option. */
  period: string;
  periodOptions: PeriodOption[];
  setPeriod: (p: string) => void;
  /** Builds an app link that keeps the selected Period. */
  href: (path: string, hash?: string) => string;
  currentQuarter: string;
  toast: (message: string) => void;
  toastMessage: string | null;
}

const OkrContext = createContext<OkrContextValue | null>(null);
export const useOkr = () => useContext(OkrContext)!;

export function OkrProvider({ children }: { children: ReactNode }) {
  const { name } = useOptionalName();
  const sock = useOkrSocket(name ?? "");
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const toast = useCallback((m: string) => {
    setToastMessage(m);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMessage(null), 4200);
  }, []);

  const options = useMemo(
    () => (sock.snapshot ? periodOptions(sock.snapshot.planStart, sock.snapshot.objectives) : []),
    [sock.snapshot],
  );
  const period = sock.snapshot
    ? normalizePeriod(params.get("period"), options)
    : (params.get("period") ?? DEFAULT_PERIOD);

  const setPeriod = useCallback(
    (p: string) => {
      const next = new URLSearchParams(params.toString());
      if (p === DEFAULT_PERIOD) next.delete("period");
      else next.set("period", p);
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );

  const href = useCallback(
    (path: string, hash?: string) => {
      const qs = period === DEFAULT_PERIOD ? "" : `?period=${encodeURIComponent(period)}`;
      return `${path}${qs}${hash ? `#${hash}` : ""}`;
    },
    [period],
  );

  const currentQuarter = useMemo(() => quarterOf(new Date()), []);

  const value: OkrContextValue = {
    ...sock,
    period,
    periodOptions: options,
    setPeriod,
    href,
    currentQuarter,
    toast,
    toastMessage,
  };
  return <OkrContext.Provider value={value}>{children}</OkrContext.Provider>;
}
