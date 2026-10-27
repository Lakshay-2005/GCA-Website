"use client";

import { motion } from "motion/react";
import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { useTheme, type ThemePreference } from "@/lib/theme";
import { cn } from "@/lib/utils";

const OPTIONS: { value: ThemePreference; label: string; icon: LucideIcon }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "Auto", icon: Monitor },
];

/** Segmented Light / Dark / Auto switch with a sliding thumb. */
export function ThemeToggle({ className, showLabels = false, layoutId = "theme-thumb" }: { className?: string; showLabels?: boolean; layoutId?: string }) {
  const { preference, setPreference } = useTheme();
  return (
    <div role="radiogroup" aria-label="Appearance" className={cn("flex rounded-xl bg-neutral-100 p-1", className)}>
      {OPTIONS.map(({ value, label, icon: Icon }) => {
        const active = preference === value;
        return (
          <button
            key={value}
            role="radio"
            aria-checked={active}
            aria-label={label}
            onClick={() => setPreference(value)}
            className={cn(
              "relative flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-lg px-2 text-[13px] font-semibold transition-colors",
              active ? "text-neutral-900" : "text-neutral-500 hover:text-neutral-800",
            )}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                className="absolute inset-0 rounded-lg bg-surface shadow-xs ring-1 ring-neutral-200"
                transition={{ type: "spring", stiffness: 500, damping: 38 }}
              />
            )}
            <Icon className="relative h-4 w-4" strokeWidth={2.25} aria-hidden="true" />
            {showLabels && <span className="relative">{label}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Compact one-tap cycle for the phone header. */
export function ThemeCycleButton() {
  const { preference, resolved, setPreference } = useTheme();
  const Icon = resolved === "dark" ? Moon : Sun;
  const next: ThemePreference = preference === "light" ? "dark" : preference === "dark" ? "system" : "light";
  return (
    <button
      onClick={() => setPreference(next)}
      aria-label={`Appearance: ${preference}. Switch to ${next}`}
      className="pressable flex h-10 w-10 items-center justify-center rounded-full text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"
    >
      <motion.span key={resolved} initial={{ rotate: -90, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} transition={{ duration: 0.25 }}>
        <Icon className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
      </motion.span>
    </button>
  );
}
