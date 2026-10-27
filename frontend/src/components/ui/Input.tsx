"use client";

import { forwardRef, useId, type InputHTMLAttributes } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  hint?: string;
  icon?: LucideIcon;
}

/** Every input has a visible, associated label (docs/12 §9, WCAG 2.2 AA — docs/12 §23). */
export const Input = forwardRef<HTMLInputElement, InputProps>(({ label, error, hint, icon: Icon, id, className, ...props }, ref) => {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const hintId = hint ? `${inputId}-hint` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-secondary font-medium text-neutral-700">
        {label}
      </label>
      <div className="relative">
        {Icon && <Icon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" strokeWidth={2} aria-hidden="true" />}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={Boolean(error)}
          aria-describedby={cn(hintId, errorId) || undefined}
          className={cn(
            "min-h-touch w-full rounded-md border bg-surface px-3 text-body text-neutral-900 placeholder:text-neutral-400",
            "transition-colors focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary",
            "disabled:bg-neutral-50 disabled:text-neutral-400",
            Icon && "pl-9",
            error ? "border-emergency" : "border-neutral-200",
            className,
          )}
          {...props}
        />
      </div>
      {hint && !error && (
        <p id={hintId} className="text-caption text-neutral-500">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="text-caption text-emergency">
          {error}
        </p>
      )}
    </div>
  );
});
Input.displayName = "Input";
