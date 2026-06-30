"use client";

import { useEffect, useRef, useState } from "react";
import type { Snapshot } from "./types";

export interface History {
  free: number[];
  swap: number[];
  cpu: number[];
}

const MAX = 90; // ~3 min at 2s

export function useSnapshot() {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const histRef = useRef<History>({ free: [], swap: [], cpu: [] });
  const [, force] = useState(0);

  useEffect(() => {
    let es: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout>;

    const connect = () => {
      es = new EventSource("/api/stream");
      es.onopen = () => setConnected(true);
      es.onmessage = (e) => {
        try {
          const s: Snapshot = JSON.parse(e.data);
          setSnap(s);
          const h = histRef.current;
          h.free.push(s.memory.free);
          h.swap.push(s.memory.swapUsed);
          h.cpu.push(s.cpu.overall);
          if (h.free.length > MAX) {
            h.free.shift();
            h.swap.shift();
            h.cpu.shift();
          }
          force((n) => n + 1);
        } catch {
          /* ignore malformed frame */
        }
      };
      es.onerror = () => {
        setConnected(false);
        es?.close();
        retry = setTimeout(connect, 2500);
      };
    };
    connect();

    return () => {
      es?.close();
      clearTimeout(retry);
    };
  }, []);

  return { snap, connected, history: histRef.current };
}
