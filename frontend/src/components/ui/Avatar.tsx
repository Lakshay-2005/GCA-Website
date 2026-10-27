import { cn } from "@/lib/utils";

/** Soft, stable per-person colour so people are recognisable at a glance. */
const TONES = [
  "from-indigo-400 to-violet-500",
  "from-sky-400 to-blue-500",
  "from-emerald-400 to-teal-500",
  "from-amber-400 to-orange-500",
  "from-rose-400 to-pink-500",
  "from-fuchsia-400 to-purple-500",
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
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br font-bold text-white shadow-inset-hi", toneFor(name), sizeClass, className)}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}
