"use client";

import { useEffect } from "react";
import { TriangleAlert } from "lucide-react";

/** Route-level error boundary: an honest failure screen with a retry, never a blank page. */
export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // Surface in the console for debugging; no user data is included.
    console.error("Route error", error.digest ?? error.message);
  }, [error]);

  return (
    <main className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-4 text-center">
      <TriangleAlert className="h-9 w-9 text-warning" aria-hidden="true" />
      <div>
        <h1 className="text-section-heading text-neutral-900">Something went wrong on this screen</h1>
        <p className="mt-1 text-body text-neutral-600">Nothing was changed. You can try again; if this keeps happening, contact your caregiver or administrator.</p>
      </div>
      <button onClick={reset} className="inline-flex min-h-touch items-center rounded-md bg-primary px-5 font-medium text-white hover:bg-primary-hover">
        Try again
      </button>
    </main>
  );
}
