import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type CareLogTone = "emergency" | "warning" | "ok" | "neutral";

export interface CareLogEntry {
  id: string;
  at: string;
  title: ReactNode;
  detail?: ReactNode;
  tone: CareLogTone;
  href?: string;
}

const DOT: Record<CareLogTone, string> = {
  emergency: "bg-emergency",
  warning: "bg-warning",
  ok: "bg-success",
  neutral: "bg-neutral-400",
};

function dayLabel(d: Date): string {
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
}

/**
 * The care log: a ledger of what happened, grouped by day, with a time rail on the left
 * (mono time, a status dot on a hairline). The same rail is used for every log in the app.
 */
export function CareLog({ entries, empty = "Nothing logged yet", large = false }: { entries: CareLogEntry[]; empty?: string; large?: boolean }) {
  if (entries.length === 0) return <p className={cn("text-neutral-500", large ? "text-[17px]" : "text-[14px]")}>{empty}</p>;

  const days: { label: string; items: CareLogEntry[] }[] = [];
  for (const e of [...entries].sort((a, b) => +new Date(b.at) - +new Date(a.at))) {
    const label = dayLabel(new Date(e.at));
    const day = days[days.length - 1];
    if (day && day.label === label) day.items.push(e);
    else days.push({ label, items: [e] });
  }

  return (
    <div className="flex flex-col gap-5">
      {days.map((day) => (
        <div key={day.label}>
          <p className={cn("mb-2 font-medium text-neutral-500", large ? "text-[16px]" : "text-[13px]")}>{day.label}</p>
          <ol className="flex flex-col">
            {day.items.map((e, i) => {
              const row = (
                <>
                  <span className={cn("tabular w-[52px] shrink-0 pt-px font-mono text-neutral-500", large ? "w-[64px] text-[15px]" : "text-[12px]")}>
                    {new Date(e.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}
                  </span>
                  <span className="relative flex w-3 shrink-0 justify-center self-stretch" aria-hidden="true">
                    {i < day.items.length - 1 && <span className="absolute bottom-[-4px] top-3 w-px bg-neutral-200" />}
                    <span className={cn("relative mt-[5px] h-2 w-2 rounded-full ring-4 ring-surface", DOT[e.tone])} />
                  </span>
                  <span className="min-w-0 flex-1 pb-4">
                    <span className={cn("block truncate font-medium text-neutral-900", large ? "text-[17px]" : "text-[14px]")}>{e.title}</span>
                    {e.detail && <span className={cn("block truncate text-neutral-500", large ? "text-[15px]" : "text-[13px]")}>{e.detail}</span>}
                  </span>
                </>
              );
              return (
                <li key={e.id}>
                  {e.href ? (
                    <Link href={e.href} className="-mx-2 flex gap-3 rounded-lg px-2 pt-2 transition-colors hover:bg-neutral-100/70">
                      {row}
                    </Link>
                  ) : (
                    <div className="flex gap-3 pt-2">{row}</div>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      ))}
    </div>
  );
}
