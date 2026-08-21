import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface BadgeProps {
  icon?: LucideIcon;
  label: string;
  className?: string;
}

/** Generic status badge. Icon + label together — never color alone (docs/12 §2.7). */
export function Badge({ icon: Icon, label, className }: BadgeProps) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-pill px-2.5 py-1 text-caption font-semibold", className)}>
      {Icon && <Icon aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2.5} />}
      {label}
    </span>
  );
}
