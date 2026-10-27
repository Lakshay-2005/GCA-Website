import { CloudOff } from "lucide-react";
import { Button } from "./Button";

interface ErrorStateProps {
  title?: string;
  description?: string;
  onRetry?: () => void;
}

/** Standard error state: what happened, whether it succeeded, what to do next (docs/12 §19). */
export function ErrorState({ title = "Something went wrong", description = "The connection may be unavailable.", onRetry }: ErrorStateProps) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-card border border-emergency/20 bg-emergency-light/50 px-6 py-12 text-center">
      <span className="mb-1 flex h-11 w-11 items-center justify-center rounded-pill bg-surface text-emergency">
        <CloudOff className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
      </span>
      <p className="text-card-heading text-neutral-900">{title}</p>
      <p className="max-w-xs text-secondary text-neutral-600">{description}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry} className="mt-2">
          Try Again
        </Button>
      )}
    </div>
  );
}
