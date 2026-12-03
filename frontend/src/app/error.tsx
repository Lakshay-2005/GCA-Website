"use client";

import { useEffect } from "react";
import { LeafFrame } from "@/components/brand/Illustration";

/** Route-level error boundary: an honest failure screen with a retry, never a blank page. */
export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // Surface in the console for debugging; no user data is included.
    console.error("Route error", error.digest ?? error.message);
  }, [error]);

  return (
    <main className="flex min-h-[60vh] flex-col items-center justify-center gap-5 px-4 text-center">
      <LeafFrame name="teapot" tint="peach" className="h-36 w-44" />
      <div>
        <h1 className="text-section-heading text-neutral-900">Something went wrong on this screen</h1>
        <p className="mx-auto mt-2 max-w-md text-body text-neutral-500">Nothing was changed. You can try again; if this keeps happening, contact your caregiver or administrator.</p>
      </div>
      <button onClick={reset} className="pressable inline-flex min-h-[48px] items-center rounded-pill bg-primary px-6 font-bold text-white hover:bg-primary-hover">
        Try again
      </button>
    </main>
  );
}
