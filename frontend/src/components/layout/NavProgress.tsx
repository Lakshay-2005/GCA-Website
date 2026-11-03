"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * Slim top progress bar for in-app navigation, so every link click gets immediate feedback
 * even while the next page's code or data is still loading.
 */
export function NavProgress() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [state, setState] = useState<"idle" | "loading" | "done">("idle");
  const doneTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || a.target === "_blank" || a.hasAttribute("download") || a.hasAttribute("data-no-progress")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      window.clearTimeout(doneTimer.current);
      setState("loading");
      // Safety: never leave the bar stuck if a handler cancelled the navigation.
      doneTimer.current = window.setTimeout(() => setState("idle"), 10_000);
    }
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  useEffect(() => {
    setState((s) => (s === "loading" ? "done" : s));
    doneTimer.current = window.setTimeout(() => setState("idle"), 350);
    return () => window.clearTimeout(doneTimer.current);
  }, [pathname, searchParams]);

  if (state === "idle") return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-[3px]" aria-hidden="true">
      <div
        className={state === "loading" ? "nav-progress-grow h-full bg-primary" : "h-full w-full bg-primary opacity-0 transition-opacity duration-300"}
      />
    </div>
  );
}
