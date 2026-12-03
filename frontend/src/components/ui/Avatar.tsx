import { cn } from "@/lib/utils";

/** Soft brand tint (one per person, stable), deep text on its own tint so people are recognisable at a glance. */
const TONES = [
  "bg-primary-light text-primary-hover",
  "bg-success-light text-success",
  "bg-info-light text-info",
  "bg-warning-light text-warning",
  "bg-lavender-light text-lavender",
];

function toneFor(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TONES[h % TONES.length];
}

export function Avatar({ name, size = "md", className }: { name: string; size?: "sm" | "md" | "lg" | "xl"; className?: string }) {
  const initials = name
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const sizeClass = { sm: "h-8 w-8 text-[12px]", md: "h-10 w-10 text-[14px]", lg: "h-14 w-14 text-[18px]", xl: "h-16 w-16 text-[20px]" }[size];

  return (
    <span
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full font-extrabold ring-1 ring-inset ring-neutral-900/5", toneFor(name), sizeClass, className)}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}
