"use client";

import { forwardRef, useId, type InputHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  label: string;
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(({ label, id, className, ...props }, ref) => {
  const generatedId = useId();
  const checkboxId = id ?? generatedId;
  return (
    <label htmlFor={checkboxId} className="flex min-h-touch cursor-pointer items-center gap-2.5 text-body text-neutral-800">
      <input
        ref={ref}
        id={checkboxId}
        type="checkbox"
        className={cn("h-5 w-5 rounded border-neutral-300 text-primary focus:ring-2 focus:ring-primary", className)}
        {...props}
      />
      {label}
    </label>
  );
});
Checkbox.displayName = "Checkbox";
