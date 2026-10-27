"use client";

import { cn } from "@/lib/utils";

interface ToggleProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

/** Visual track is compact, but the clickable/tappable area meets the 44px touch-target minimum (docs/12 §23). */
export function Toggle({ label, checked, onChange, disabled }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "flex min-h-touch min-w-touch shrink-0 items-center justify-center",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 rounded-md",
        disabled && "cursor-not-allowed opacity-50",
      )}
    >
      <span className={cn("relative inline-flex h-7 w-12 items-center rounded-pill transition-colors", checked ? "bg-primary" : "bg-neutral-300")}>
        <span className={cn("inline-block h-5 w-5 transform rounded-full bg-surface shadow-xs transition-transform", checked ? "translate-x-6" : "translate-x-1")} />
      </span>
    </button>
  );
}
