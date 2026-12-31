"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export type ConnectionStatus = "connecting" | "open" | "reconnecting";

export class RequestError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

interface Incoming {
  type: string;
  requestId?: string;
  code?: string;
  message?: string;
}

interface Options<In> {
  /** Server path, e.g. `/ws/okr`. */
  path: string;
  /** A change (e.g. a new display name) forces a fresh connection. */
  identity: string;
  /** Receives every message that does not answer a pending request. */
  onMessage: (message: In) => void;
  /** Return true to give up instead of reconnecting. */
  onClose?: (code: number) => boolean;
}

/**
 * Keeps a WebSocket open, reconnecting with backoff, and matches `ok` and `error` replies to
 * requests. The server sends full state on connect, so reconnecting resynchronises.
 */
export function useRequestSocket<Out extends object, In extends Incoming>(options: Options<In>) {
  type Ok = Extract<In, { type: "ok" }>;
  const { path, identity } = options;
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const wsRef = useRef<WebSocket | null>(null);
  /** The identity the current socket was opened with. */
  const wsIdentityRef = useRef<string | null>(null);
  const handlers = useRef(options);
  const pending = useRef(
    new Map<string, { resolve: (m: Ok) => void; reject: (e: RequestError) => void }>(),
  );

  useEffect(() => {
    handlers.current = options;
  });

  useEffect(() => {
    let stopped = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      const protocol = location.protocol === "https:" ? "wss" : "ws";
      const ws = new WebSocket(`${protocol}://${location.host}${path}`);
      wsRef.current = ws;
      wsIdentityRef.current = identity;
      ws.onopen = () => {
        attempt = 0;
        setStatus("open");
      };
      ws.onmessage = (event) => {
        const message = JSON.parse(event.data as string) as In;
        const request = message.requestId ? pending.current.get(message.requestId) : undefined;
        if (request && (message.type === "ok" || message.type === "error")) {
          pending.current.delete(message.requestId!);
          if (message.type === "ok") request.resolve(message as Ok);
          else request.reject(new RequestError(message.message ?? "", message.code ?? "error"));
        } else handlers.current.onMessage(message);
      };
      ws.onclose = (event) => {
        // A superseded socket (e.g. React strict-mode remount) must not clobber the live one.
        if (wsRef.current === ws) wsRef.current = null;
        for (const request of pending.current.values())
          request.reject(new RequestError("Connection lost", "connection"));
        pending.current.clear();
        if (stopped || handlers.current.onClose?.(event.code)) return;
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
  }, [path, identity]);

  const send = useCallback((message: Out) => {
    return new Promise<Ok>((resolve, reject) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN)
        return reject(new RequestError("Not connected. Please try again.", "connection"));
      const requestId = crypto.randomUUID();
      pending.current.set(requestId, { resolve, reject });
      ws.send(JSON.stringify({ ...message, requestId }));
    });
  }, []);

  /**
   * Resolves once an open socket was created with the given identity. Used after the display
   * name changed, because the server reads the name when the socket opens.
   */
  const whenOpen = useCallback(async (wanted: string) => {
    for (let i = 0; i < 100; i++) {
      if (wsRef.current?.readyState === WebSocket.OPEN && wsIdentityRef.current === wanted) return;
      await new Promise((r) => setTimeout(r, 100));
    }
  }, []);

  return { status, send, whenOpen };
}
