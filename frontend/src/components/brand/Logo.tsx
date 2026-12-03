import { cn } from "@/lib/utils";

/**
 * Sahaay mark (Brand Kit assets/Brand/sahaay-mark.svg): a rose circle holding a
 * hand-drawn heart, with a blush stroke cradling it like a hand. `inverse` is the
 * white mark for use on a rose fill.
 */
export function LogoMark({ className, inverse = false }: { className?: string; inverse?: boolean }) {
  return (
    <svg viewBox="0 0 96 96" xmlns="http://www.w3.org/2000/svg" className={cn("h-9 w-9 shrink-0", className)} aria-hidden="true">
      <circle cx="48" cy="48" r="48" fill={inverse ? "#FFFFFF" : "#B44A62"} />
      <path
        d="M48 72s-20-12.5-20-28.5A11 11 0 0 1 48 36a11 11 0 0 1 20 7.5C68 59.5 48 72 48 72z"
        fill="none"
        stroke={inverse ? "#B44A62" : "#FFFFFF"}
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M30 60c6 6 12 8 18 8" fill="none" stroke={inverse ? "#E7A9B6" : "#F6E1E3"} strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

interface LogoProps {
  className?: string;
  markClassName?: string;
  /** Kept for API compatibility: the lockup always uses theme ink. */
  tone?: "light" | "dark";
  showWordmark?: boolean;
  size?: "md" | "lg";
}

/** Full lockup: mark + "Sahaay" in Fraunces + the descriptor eyebrow. */
export function Logo({ className, markClassName, showWordmark = true, size = "md" }: LogoProps) {
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <LogoMark className={cn(size === "lg" ? "h-11 w-11" : "h-9 w-9", markClassName)} />
      {showWordmark && (
        <div className="leading-none">
          <p className={cn("font-display font-semibold text-neutral-900", size === "lg" ? "text-[26px]" : "text-[22px]")}>Sahaay</p>
          <p className="mt-1 whitespace-nowrap text-[9px] font-extrabold uppercase tracking-[0.1em] text-neutral-500">Geriatric Care Assistant</p>
        </div>
      )}
    </div>
  );
}
