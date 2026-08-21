import { cn } from "@/lib/utils";

/**
 * GCA brand mark — an original geometric shield enclosing a pulse line,
 * communicating "care + safety" without referencing any external brand.
 * Used consistently across the sidebar, auth screens, and PWA chrome.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg" className={cn("h-9 w-9", className)} aria-hidden="true">
      <path
        d="M20 3.5 33 8.5V19c0 9.2-5.6 15.6-13 17.5C12.6 34.6 7 28.2 7 19V8.5L20 3.5Z"
        fill="#2563EB"
      />
      <path
        d="M20 3.5 33 8.5V19c0 9.2-5.6 15.6-13 17.5C12.6 34.6 7 28.2 7 19V8.5L20 3.5Z"
        fill="url(#gca-logo-gradient)"
        fillOpacity="0.35"
      />
      <path
        d="M11.5 20.5h3.6l2-4.6 2.8 8.6 2.2-5.4 1.4 1.4h5"
        stroke="white"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <defs>
        <linearGradient id="gca-logo-gradient" x1="7" y1="3.5" x2="33" y2="36.5" gradientUnits="userSpaceOnUse">
          <stop stopColor="white" stopOpacity="0.4" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </linearGradient>
      </defs>
    </svg>
  );
}

interface LogoProps {
  className?: string;
  markClassName?: string;
  tone?: "light" | "dark";
  showWordmark?: boolean;
}

/** Full lockup: mark + "GCA" wordmark + tagline. `tone="dark"` is for use on dark surfaces (sidebar). */
export function Logo({ className, markClassName, tone = "dark", showWordmark = true }: LogoProps) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <LogoMark className={markClassName} />
      {showWordmark && (
        <div className="leading-none">
          <p className={cn("text-card-heading font-bold tracking-tight", tone === "dark" ? "text-white" : "text-neutral-900")}>GCA</p>
          <p className={cn("text-caption", tone === "dark" ? "text-white/50" : "text-neutral-500")}>Care &amp; Safety</p>
        </div>
      )}
    </div>
  );
}
