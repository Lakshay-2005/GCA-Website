import Image from "next/image";
import { cn } from "@/lib/utils";

/** Hand-drawn gouache objects from the brand illustration set (public/illustrations). */
export type IllustrationName =
  | "armchair" | "caring-hands" | "chai" | "clock" | "diya" | "glasses" | "home" | "lamp"
  | "marigolds" | "person-caregiver" | "person-nana" | "person-nani" | "phone" | "photo-album"
  | "pill-organiser" | "plant" | "radio" | "reminder-card" | "shawl" | "teapot" | "voice-bubble"
  | "walking-stick" | "water-glass" | "wristband";

/** Decorative by default (empty alt); pass `alt` when the picture carries meaning. */
export function Illustration({
  name,
  className,
  alt = "",
  priority,
  size = 240,
}: {
  name: IllustrationName;
  className?: string;
  alt?: string;
  priority?: boolean;
  size?: number;
}) {
  return (
    <Image
      src={`/illustrations/${name}.webp`}
      alt={alt}
      width={size}
      height={name.startsWith("person-") ? Math.round(size * 1.09) : size}
      priority={priority}
      draggable={false}
      className={cn("pointer-events-none select-none object-contain", className)}
    />
  );
}

/**
 * The signature leaf frame (Brand Kit §5): a tinted panel with two opposite
 * rounded corners and a blush blob offset behind it, holding an illustration.
 */
export function LeafFrame({
  name,
  className,
  tint = "rose",
  imgClassName,
  priority,
}: {
  name: IllustrationName;
  className?: string;
  tint?: "rose" | "sage" | "peach" | "teal" | "lavender";
  imgClassName?: string;
  priority?: boolean;
}) {
  const bg = {
    rose: "bg-primary-light",
    sage: "bg-success-light",
    peach: "bg-warning-light",
    teal: "bg-info-light",
    lavender: "bg-lavender-light",
  }[tint];
  return (
    <div className={cn("relative isolate", className)} aria-hidden="true">
      <div className="leaf-frame absolute -right-3 -top-3 -z-10 h-full w-full bg-warning-light/70" />
      <div className={cn("leaf-frame flex h-full w-full items-center justify-center overflow-hidden", bg)}>
        <Illustration name={name} priority={priority} className={cn("h-[78%] w-auto", imgClassName)} />
      </div>
    </div>
  );
}

/** Blush ribbons (Brand Kit motif): thin wave lines bleeding off one corner. Never behind body text. */
export function BlushRibbons({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 800 400" className={cn("pointer-events-none", className)} aria-hidden="true" fill="none" preserveAspectRatio="none">
      <g stroke="rgb(var(--primary))" strokeLinecap="round" opacity="0.35">
        <path d="M-20 300C150 180 300 360 480 230S760 120 820 160" strokeWidth="2" />
        <path d="M-20 312C150 192 300 372 480 242S760 132 820 172" strokeWidth="1.5" opacity=".75" />
        <path d="M-20 324C150 204 300 384 480 254S760 144 820 184" strokeWidth="1.2" opacity=".55" />
        <path d="M-20 336C150 216 300 396 480 266S760 156 820 196" strokeWidth="1" opacity=".4" />
      </g>
    </svg>
  );
}
