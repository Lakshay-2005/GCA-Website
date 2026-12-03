"use client";

import { useCallback } from "react";
import { motion } from "motion/react";
import { Moon, Pill, Sun, Sunrise, Sunset } from "lucide-react";
import { useOwnElderId } from "@/hooks/useOwnElderId";
import { useFetch } from "@/hooks/useFetch";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { useDoseActions } from "@/hooks/useDoseActions";
import { MedicationApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { MedicationCalendar } from "@/components/domain/MedicationCalendar";
import { PageHeader } from "@/components/ui/PageHeader";
import { CardSkeleton } from "@/components/ui/Skeleton";
import { DoseList, type DoseRow } from "@/components/domain/DoseList";
import { isToday } from "@/lib/labels";
import type { Medication } from "@/types/api";

/** Time-of-day language is easier than clock times alone (research: plain, linear medication UIs). */
const PERIODS = [
  { key: "morning", label: "Morning", icon: Sunrise, from: 0, to: 12 },
  { key: "afternoon", label: "Afternoon", icon: Sun, from: 12, to: 17 },
  { key: "evening", label: "Evening", icon: Sunset, from: 17, to: 21 },
  { key: "night", label: "Night", icon: Moon, from: 21, to: 24 },
] as const;

function scheduleText(times: string[]): string {
  const fmt = times.map((t) => {
    const [h, m] = t.split(":").map(Number);
    const d = new Date();
    d.setHours(h ?? 0, m ?? 0, 0, 0);
    return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  });
  return `Every day at ${fmt.join(", ")}`;
}

/** Elder medicine: today grouped by time of day with Taken / Snooze / Skip, then each medicine's schedule. */
export default function ElderMedicationsPage() {
  const { elderId, isLoading: elderLoading } = useOwnElderId();
  if (elderLoading || !elderId) return <CardSkeleton />;
  return <ElderMedicationsContent elderId={elderId} />;
}

function ElderMedicationsContent({ elderId }: { elderId: string }) {
  const { data, isLoading, error, reload } = useFetch<Medication[]>(() => MedicationApi.list(elderId), [elderId]);
  const refresh = useCallback(() => reload(), [reload]);
  useRealtimeEvent("medication.updated", refresh);
  const actions = useDoseActions(refresh);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader art="pill-organiser" title="My medicine" description="Tap “I took it” after each dose. Your caregiver sees what you record." size="elder" />
      <AsyncView
        data={data}
        isLoading={isLoading}
        error={error}
        onRetry={reload}
        isEmpty={(items) => items.length === 0}
        emptyTitle="No medicine scheduled"
        emptyDescription="Your caregiver has not added any medicine yet."
        emptyIcon={Pill} emptyIllustration="pill-organiser"
      >
        {(medications) => {
          const doses: DoseRow[] = medications.flatMap((m) => m.doses.filter((d) => isToday(d.scheduledFor)).map((d) => ({ ...d, medicationName: m.name, dosage: m.dosage })));
          const groups = PERIODS.map((p) => ({ ...p, doses: doses.filter((d) => {
            const h = new Date(d.scheduledFor).getHours();
            return h >= p.from && h < p.to;
          }) })).filter((g) => g.doses.length);

          return (
            <div className="flex flex-col gap-6">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
              <section aria-labelledby="today-meds" className="flex flex-col gap-4">
                <h2 id="today-meds" className="sr-only">
                  Today
                </h2>
                {groups.length === 0 && (
                  <p className="rounded-[28px] border border-neutral-200/70 bg-surface p-6 text-elder-body text-neutral-600 shadow-card">Nothing scheduled for the rest of today.</p>
                )}
                {groups.map((g, i) => (
                  <motion.div
                    key={g.key}
                    initial={{ opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.4, delay: i * 0.06, ease: [0.22, 1, 0.36, 1] }}
                    className="rounded-[28px] border border-neutral-200/70 bg-surface px-6 pb-2 pt-5 shadow-card"
                  >
                    <h3 className="flex items-center gap-2.5 text-[15px] font-bold uppercase tracking-wider text-neutral-500">
                      <g.icon className="h-5 w-5 text-primary" strokeWidth={2.25} aria-hidden="true" /> {g.label}
                    </h3>
                    <DoseList doses={g.doses} large showMedication {...actions} />
                  </motion.div>
                ))}
              </section>

              <aside aria-labelledby="all-meds" className="flex flex-col gap-3 lg:sticky lg:top-8 lg:self-start">
                <h2 id="all-meds" className="px-1 text-[22px] font-bold text-neutral-900">
                  All my medicine
                </h2>
                {medications.map((m) => (
                  <div key={m.id} className="flex items-start gap-4 rounded-[22px] border border-neutral-200/70 bg-surface p-5 shadow-card">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary-light text-primary">
                      <Pill className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-elder-body font-semibold text-neutral-900">
                        {m.name} <span className="font-normal text-neutral-500">· {m.dosage}</span>
                      </p>
                      <p className="text-[17px] text-neutral-600">{scheduleText(m.scheduleTimes)}</p>
                      {m.instructions && <p className="mt-1 text-[17px] text-neutral-500">{m.instructions}</p>}
                    </div>
                  </div>
                ))}
              </aside>
            </div>
            <MedicationCalendar medications={medications} />
            </div>
          );
        }}
      </AsyncView>
    </div>
  );
}
