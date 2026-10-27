"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { getRealtimeStatus, getSocket, subscribeRealtimeStatus, type RealtimeStatus } from "@/lib/realtime/socket";

/**
 * Subscribes to a realtime application event for the component's lifetime.
 * The latest handler is always used (no stale closures) and exactly one
 * listener is registered per mount, so re-renders never duplicate side effects.
 */
export function useRealtimeEvent<T = unknown>(event: string, handler: (payload: T) => void) {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const listener = (payload: T) => handlerRef.current(payload);
    socket.on(event, listener);
    return () => {
      socket.off(event, listener);
    };
  }, [event]);
}

/** Live connection state for the "Live / Reconnecting / Offline" indicator. */
export function useRealtimeStatus(): RealtimeStatus {
  return useSyncExternalStore(subscribeRealtimeStatus, getRealtimeStatus, () => "offline");
}
