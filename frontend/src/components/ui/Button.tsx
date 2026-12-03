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
  primary: "bg-primary text-white shadow-xs hover:bg-primary-hover disabled:bg-neutral-300 disabled:text-neutral-500 disabled:shadow-none",
  secondary:
    "bg-surface text-neutral-900 border border-neutral-300 hover:border-neutral-900/40 hover:bg-neutral-50 disabled:text-neutral-400",
  destructive: "bg-surface text-emergency border border-emergency/30 hover:border-emergency/60 hover:bg-emergency-light disabled:text-neutral-400",
  emergency: "bg-emergency text-white shadow-xs hover:bg-emergency-hover disabled:bg-neutral-300",
  ghost: "bg-transparent text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "text-[14px] px-4 min-h-[40px] gap-1.5 rounded-pill",
  md: "text-[15px] px-5 min-h-touch gap-2 rounded-pill",
  lg: "text-[17px] px-7 min-h-[54px] gap-2 rounded-pill",
  elder: "text-elder-body px-8 min-h-[62px] font-extrabold gap-2.5 rounded-pill",
};

/** Primary/Secondary/Destructive/Emergency button variants (docs/12 §8). Emergency is always visually distinct. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = "primary", size = "md", isLoading, fullWidth, disabled, className, children, ...props }, ref) => {
    return (
      <button
        ref={ref}
        disabled={disabled || isLoading}
        className={cn(
          "pressable inline-flex select-none items-center justify-center font-bold",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
          variant === "emergency" || variant === "destructive" ? "focus-visible:ring-emergency" : "focus-visible:ring-primary",
          "disabled:cursor-not-allowed",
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
