"use client";

import { useEffect } from "react";

/** Registers the PWA service worker for installability and basic offline shell caching. */
export function PwaRegister() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => {
        // PWA registration is a progressive enhancement; failures are non-fatal.
      });
    }
  }, []);

  return null;
}
