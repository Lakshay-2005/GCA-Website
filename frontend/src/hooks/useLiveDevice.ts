"use client";

import { useEffect, useRef } from "react";
import { useRealtimeEvent } from "./useRealtimeEvent";

const DEVICE_EVENTS = ["device.updated", "device.offline", "telemetry.updated"] as const;

/**
 * Keeps device online/offline status current without a page reload.
 *
 * Realtime events cover readings arriving and the server's staleness job flipping a device to
 * STALE/OFFLINE. "Online" is time-based (age of the newest reading), so a light poll while the tab
 * is visible also catches a missed socket event or a dropped realtime connection.
 */
export function useLiveDevice(reload: () => void, pollMs = 20_000) {
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  const handler = () => reloadRef.current();

  useRealtimeEvent(DEVICE_EVENTS[0], handler);
  useRealtimeEvent(DEVICE_EVENTS[1], handler);
  useRealtimeEvent(DEVICE_EVENTS[2], handler);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") reloadRef.current();
    };
    const id = window.setInterval(tick, pollMs);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [pollMs]);
}
