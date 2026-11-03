"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { MedicationApi } from "@/lib/api/endpoints";
import { Skeleton } from "@/components/ui/Skeleton";
import { cn } from "@/lib/utils";
import type { Medication, MedicationDose, MedicationDoseStatus } from "@/types/api";

type CalStatus = MedicationDoseStatus | "PLANNED";

interface CalDose {
  key: string;
  medicationId: string;
  name: string;
  dosage: string;
  at: Date;
  status: CalStatus;
  confirmedAt: string | null;
}

const STATUS: Record<CalStatus, { label: string; dot: string; text: string }> = {
  TAKEN: { label: "Taken", dot: "bg-success", text: "text-success" },
  DELAYED: { label: "Taken late", dot: "bg-warning", text: "text-warning" },
  MISSED: { label: "Missed", dot: "bg-emergency", text: "text-emergency" },
  SKIPPED: { label: "Skipped", dot: "bg-neutral-400", text: "text-neutral-500" },
  DUE: { label: "Due now", dot: "bg-primary", text: "text-primary" },
  UPCOMING: { label: "Upcoming", dot: "border-2 border-primary bg-surface", text: "text-neutral-600" },
  PLANNED: { label: "Scheduled", dot: "border-2 border-neutral-300 bg-surface", text: "text-neutral-500" },
};
const LEGEND: CalStatus[] = ["TAKEN", "DELAYED", "MISSED", "SKIPPED", "UPCOMING"];

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Monday-first grid of the month, padded to whole weeks. */
function monthGrid(month: Date): Date[] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = new Date(first);
  start.setDate(1 - ((first.getDay() + 6) % 7));
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const cells = Math.ceil(((first.getDay() + 6) % 7 + last.getDate()) / 7) * 7;
  return Array.from({ length: cells }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
}

/** Real doses (history + next 36 h), plus the schedule projected forward for days the server has not created yet. */
function buildDoses(meds: Medication[], history: Record<string, MedicationDose[]>, grid: Date[]): CalDose[] {
  const out: CalDose[] = [];
  const now = Date.now();
  for (const m of meds) {
    const real = new Map<string, MedicationDose>();
    for (const d of [...(history[m.id] ?? []), ...m.doses]) real.set(d.id, d);
    const taken = new Set<string>();
    for (const d of real.values()) {
      const at = new Date(d.scheduledFor);
      taken.add(`${dayKey(at)}:${at.getHours()}:${at.getMinutes()}`);
      out.push({ key: d.id, medicationId: m.id, name: m.name, dosage: m.dosage, at, status: d.status, confirmedAt: d.confirmedAt });
    }
    if (!m.isActive) continue;
    for (const day of grid) {
      for (const t of m.scheduleTimes) {
        const [h, min] = t.split(":").map(Number);
        const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h ?? 0, min ?? 0);
        if (+at <= now || taken.has(`${dayKey(at)}:${at.getHours()}:${at.getMinutes()}`)) continue;
        out.push({ key: `${m.id}:${+at}`, medicationId: m.id, name: m.name, dosage: m.dosage, at, status: "PLANNED", confirmedAt: null });
      }
    }
  }
  return out.sort((a, b) => +a.at - +b.at);
}

/**
 * Medicine calendar: every dose of the month as a dot coloured by what happened to it, the month's
 * adherence, and the selected day as an agenda on the care-log time rail.
 */
export function MedicationCalendar({ medications }: { medications: Medication[] }) {
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [selected, setSelected] = useState(() => new Date());
  const [history, setHistory] = useState<Record<string, MedicationDose[]> | null>(null);
  const ids = medications.map((m) => m.id).join(",");

  useEffect(() => {
    let cancelled = false;
    Promise.all(medications.map((m) => MedicationApi.history(m.id).then((r) => [m.id, r.data.doses] as const).catch(() => [m.id, []] as const))).then((pairs) => {
      if (!cancelled) setHistory(Object.fromEntries(pairs));
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);

  const grid = useMemo(() => monthGrid(month), [month]);
  const doses = useMemo(() => (history ? buildDoses(medications, history, grid) : []), [medications, history, grid]);
  const byDay = useMemo(() => {
    const map = new Map<string, CalDose[]>();
    for (const d of doses) {
      const k = dayKey(d.at);
      map.set(k, [...(map.get(k) ?? []), d]);
    }
    return map;
  }, [doses]);

  const inMonth = doses.filter((d) => d.at.getMonth() === month.getMonth() && d.at.getFullYear() === month.getFullYear());
  const decided = inMonth.filter((d) => d.status === "TAKEN" || d.status === "DELAYED" || d.status === "MISSED");
  const onTime = decided.filter((d) => d.status === "TAKEN").length;
  const late = decided.filter((d) => d.status === "DELAYED").length;
  const missed = decided.filter((d) => d.status === "MISSED").length;
  const rate = decided.length ? Math.round(((onTime + late) / decided.length) * 100) : null;
  const todayKey = dayKey(new Date());
  const agenda = byDay.get(dayKey(selected)) ?? [];

  function shift(by: number) {
    const next = new Date(month.getFullYear(), month.getMonth() + by, 1);
    setMonth(next);
    setSelected(next.getMonth() === new Date().getMonth() && next.getFullYear() === new Date().getFullYear() ? new Date() : next);
  }

  return (
    <section aria-labelledby="cal-heading" className="overflow-hidden rounded-2xl border border-neutral-200/80 bg-surface shadow-card">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200/70 px-5 py-3">
        <h2 id="cal-heading" className="text-[17px] font-semibold text-neutral-900">
          {month.toLocaleDateString([], { month: "long", year: "numeric" })}
        </h2>
        <div className="flex items-center gap-1">
          <button onClick={() => shift(-1)} aria-label="Previous month" className="flex h-9 w-9 items-center justify-center rounded-lg text-neutral-600 transition-colors hover:bg-neutral-100">
            <ChevronLeft className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
          </button>
          <button
            onClick={() => {
              setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
              setSelected(new Date());
            }}
            className="h-9 rounded-lg px-3 text-[13px] font-medium text-neutral-700 transition-colors hover:bg-neutral-100"
          >
            Today
          </button>
          <button onClick={() => shift(1)} aria-label="Next month" className="flex h-9 w-9 items-center justify-center rounded-lg text-neutral-600 transition-colors hover:bg-neutral-100">
            <ChevronRight className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="p-4 sm:p-5">
          {history === null ? (
            <Skeleton className="h-[320px] rounded-xl" />
          ) : (
            <>
              <div className="grid grid-cols-7 gap-1 pb-2">
                {WEEKDAYS.map((d) => (
                  <span key={d} className="text-center text-[12px] text-neutral-500">
                    {d}
                  </span>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1" role="grid" aria-label="Doses by day">
                {grid.map((day) => {
                  const k = dayKey(day);
                  const items = byDay.get(k) ?? [];
                  const out = day.getMonth() !== month.getMonth();
                  const isSel = k === dayKey(selected);
                  const missedDay = items.some((d) => d.status === "MISSED");
                  return (
                    <button
                      key={k}
                      role="gridcell"
                      aria-selected={isSel}
                      aria-label={`${day.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}: ${items.length} doses`}
                      onClick={() => setSelected(day)}
                      className={cn(
                        "flex min-h-[64px] flex-col items-start gap-1.5 rounded-lg border p-2 text-left transition-colors sm:min-h-[76px]",
                        isSel ? "border-primary/60 bg-primary-light/50" : "border-transparent hover:bg-neutral-100/70",
                        out && "opacity-40",
                      )}
                    >
                      <span
                        className={cn(
                          "tabular flex h-6 min-w-6 items-center justify-center rounded-md px-1 text-[13px]",
                          k === todayKey ? "bg-primary font-semibold text-white" : missedDay ? "font-semibold text-emergency" : "text-neutral-700",
                        )}
                      >
                        {day.getDate()}
                      </span>
                      <span className="flex flex-wrap gap-1" aria-hidden="true">
                        {items.slice(0, 8).map((d) => (
                          <span key={d.key} className={cn("h-2 w-2 rounded-full", STATUS[d.status].dot)} />
                        ))}
                      </span>
                    </button>
                  );
                })}
              </div>
              <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-2" aria-label="Legend">
                {LEGEND.map((s) => (
                  <li key={s} className="flex items-center gap-1.5 text-[12px] text-neutral-500">
                    <span className={cn("h-2 w-2 rounded-full", STATUS[s].dot)} aria-hidden="true" />
                    {STATUS[s].label}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>

        <aside className="flex flex-col gap-5 border-t border-neutral-200/70 bg-surface-2 p-5 lg:border-l lg:border-t-0">
          <div>
            <p className="text-[13px] text-neutral-500">Taken this month</p>
            <p className="tabular mt-1 text-[36px] font-semibold leading-10 text-neutral-900">{rate === null ? "–" : `${rate}%`}</p>
            {decided.length > 0 && (
              <>
                <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-neutral-200" aria-hidden="true">
                  <span className="bg-success" style={{ width: `${(onTime / decided.length) * 100}%` }} />
                  <span className="bg-warning" style={{ width: `${(late / decided.length) * 100}%` }} />
                  <span className="bg-emergency" style={{ width: `${(missed / decided.length) * 100}%` }} />
                </div>
                <p className="tabular mt-2 text-[13px] text-neutral-500">
                  {onTime} on time · {late} late · {missed} missed
                </p>
              </>
            )}
          </div>

          <div className="min-h-[160px]">
            <p className="mb-2 text-[15px] font-semibold text-neutral-900">{selected.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}</p>
            <AnimatePresence mode="wait" initial={false}>
              <motion.ol
                key={dayKey(selected)}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                className="flex flex-col"
              >
                {agenda.length === 0 ? (
                  <li className="text-[14px] text-neutral-500">No doses this day</li>
                ) : (
                  agenda.map((d, i) => (
                    <li key={d.key} className="flex gap-3 pt-2">
                      <span className="tabular w-[44px] shrink-0 pt-px font-mono text-[12px] text-neutral-500">
                        {d.at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}
                      </span>
                      <span className="relative flex w-3 shrink-0 justify-center self-stretch" aria-hidden="true">
                        {i < agenda.length - 1 && <span className="absolute bottom-[-4px] top-3 w-px bg-neutral-200" />}
                        <span className={cn("relative mt-[5px] h-2 w-2 rounded-full ring-4 ring-surface-2", STATUS[d.status].dot)} />
                      </span>
                      <span className="min-w-0 flex-1 pb-3">
                        <span className="block truncate text-[14px] font-medium text-neutral-900">
                          {d.name} <span className="font-normal text-neutral-500">· {d.dosage}</span>
                        </span>
                        <span className={cn("block text-[13px]", STATUS[d.status].text)}>
                          {STATUS[d.status].label}
                          {d.confirmedAt && ` at ${new Date(d.confirmedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}`}
                        </span>
                      </span>
                    </li>
                  ))
                )}
              </motion.ol>
            </AnimatePresence>
          </div>
        </aside>
      </div>
    </section>
  );
}
