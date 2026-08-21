import { cn } from "@/lib/utils";

export function Avatar({ name, size = "md" }: { name: string; size?: "sm" | "md" | "lg" }) {
  const initials = name
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const sizeClass = { sm: "h-8 w-8 text-caption", md: "h-10 w-10 text-secondary", lg: "h-14 w-14 text-card-heading" }[size];

  return (
    <span
      className={cn("inline-flex items-center justify-center rounded-pill bg-primary-light font-semibold text-primary", sizeClass)}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}
