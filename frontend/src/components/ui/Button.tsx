"use client";

import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";
import { Spinner } from "./Spinner";

export type ButtonVariant = "primary" | "secondary" | "destructive" | "emergency" | "ghost";
export type ButtonSize = "sm" | "md" | "lg" | "elder";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  fullWidth?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: "bg-primary text-white shadow-xs hover:bg-primary-hover focus-visible:ring-primary disabled:bg-neutral-300 disabled:shadow-none",
  secondary:
    "bg-surface text-neutral-700 border border-neutral-200 shadow-xs hover:border-neutral-300 hover:bg-neutral-50 focus-visible:ring-primary disabled:text-neutral-400",
  destructive:
    "bg-surface text-emergency border border-emergency/30 hover:border-emergency hover:bg-emergency-light focus-visible:ring-emergency disabled:text-neutral-400",
  emergency: "bg-emergency text-white shadow-xs hover:bg-emergency-hover focus-visible:ring-emergency disabled:bg-neutral-300 font-semibold",
  ghost: "bg-transparent text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 focus-visible:ring-primary",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "text-secondary px-3 min-h-touch gap-1.5",
  md: "text-body px-4 min-h-touch gap-2",
  lg: "text-body px-6 min-h-[52px] gap-2",
  elder: "text-elder-body px-8 min-h-touch-elder font-semibold gap-2.5",
};

/** Primary/Secondary/Destructive/Emergency button variants (docs/12 §8). Emergency is always visually distinct. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = "primary", size = "md", isLoading, fullWidth, disabled, className, children, ...props }, ref) => {
    return (
      <button
        ref={ref}
        disabled={disabled || isLoading}
        className={cn(
          "inline-flex items-center justify-center rounded-md font-medium transition-all duration-150 ease-out",
          "active:scale-[0.98]",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
          "disabled:cursor-not-allowed disabled:active:scale-100",
          VARIANT_CLASSES[variant],
          SIZE_CLASSES[size],
          fullWidth && "w-full",
          className,
        )}
        {...props}
      >
        {isLoading && <Spinner size="sm" className={variant === "primary" || variant === "emergency" ? "text-white" : undefined} />}
        {children}
      </button>
    );
  },
);
Button.displayName = "Button";
