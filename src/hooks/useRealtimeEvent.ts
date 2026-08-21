"use client";

import { useEffect } from "react";
import { getSocket } from "@/lib/realtime/socket";

/** Subscribes to a real-time application event for the lifetime of the component. */
export function useRealtimeEvent<T = unknown>(event: string, handler: (payload: T) => void) {
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    socket.on(event, handler);
    return () => {
      socket.off(event, handler);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event]);
}
