"use client";

import { forwardRef, useId, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  error?: string;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(({ label, error, id, className, ...props }, ref) => {
  const generatedId = useId();
  const textareaId = id ?? generatedId;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={textareaId} className="text-secondary font-medium text-neutral-700">
        {label}
      </label>
      <textarea
        ref={ref}
        id={textareaId}
        aria-invalid={Boolean(error)}
        className={cn(
          "rounded-md border bg-surface px-3 py-2 text-body text-neutral-900 placeholder:text-neutral-400",
          "transition-colors focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary",
          error ? "border-emergency" : "border-neutral-200",
          className,
        )}
        {...props}
      />
      {error && <p className="text-caption text-emergency">{error}</p>}
    </div>
  );
});
Textarea.displayName = "Textarea";
