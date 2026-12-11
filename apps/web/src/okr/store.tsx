"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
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
import type { OkrClientMessage, OkrErrorCode, OkrServerMessage } from "@retroboard/protocol";
import { useOptionalName } from "@/lib/me";

export type OkrStatus = "connecting" | "open" | "reconnecting";
type OkMessage = Extract<OkrServerMessage, { type: "ok" }>;

export class OkrRequestError extends Error {
  constructor(
    message: string,
    readonly code: OkrErrorCode | "connection",
  ) {
    super(message);
  }
}

function useOkrSocket(identity: string) {
  const [snapshot, setSnapshot] = useState<OkrSnapshot | null>(null);
  const [status, setStatus] = useState<OkrStatus>("connecting");
  const wsRef = useRef<WebSocket | null>(null);
  /** The display name the current socket was opened with. */
  const wsIdentityRef = useRef<string | null>(null);
  const pending = useRef(
    new Map<string, { resolve: (m: OkMessage) => void; reject: (e: OkrRequestError) => void }>(),
  );

  useEffect(() => {
    let stopped = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      const ws = new WebSocket(`${proto}://${location.host}/ws/okr`);
      wsRef.current = ws;
      wsIdentityRef.current = identity;
      ws.onopen = () => {
        attempt = 0;
        setStatus("open");
      };
      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data as string) as OkrServerMessage;
        if (msg.type === "okrState") setSnapshot(msg.snapshot);
        else if (msg.type === "ok" && msg.requestId) {
          pending.current.get(msg.requestId)?.resolve(msg);
          pending.current.delete(msg.requestId);
        } else if (msg.type === "error" && msg.requestId) {
          pending.current.get(msg.requestId)?.reject(new OkrRequestError(msg.message, msg.code));
          pending.current.delete(msg.requestId);
        }
      };
      ws.onclose = () => {
        if (wsRef.current === ws) wsRef.current = null;
        for (const p of pending.current.values())
          p.reject(new OkrRequestError("Connection lost", "connection"));
        pending.current.clear();
        if (stopped) return;
        setStatus("reconnecting");
        timer = setTimeout(connect, Math.min(10_000, 500 * 2 ** attempt++));
      };
    };
    connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      wsRef.current?.close();
    };
    // A new display name needs a fresh connection: the server reads it when the socket opens.
  }, [identity]);

  const send = useCallback((msg: OkrClientMessage) => {
    return new Promise<OkMessage>((resolve, reject) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN)
        return reject(new OkrRequestError("Not connected. Please try again.", "connection"));
      const requestId = crypto.randomUUID();
      pending.current.set(requestId, { resolve, reject });
      ws.send(JSON.stringify({ ...msg, requestId }));
    });
  }, []);

  /**
   * Resolves once an open socket was created with the given display name. Used after the name
   * changed, because the server reads the name when the socket opens.
   */
  const whenOpen = useCallback(async (identity: string) => {
    for (let i = 0; i < 100; i++) {
      if (wsRef.current?.readyState === WebSocket.OPEN && wsIdentityRef.current === identity)
        return;
      await new Promise((r) => setTimeout(r, 100));
    }
  }, []);

  return { snapshot, status, send, whenOpen };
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
