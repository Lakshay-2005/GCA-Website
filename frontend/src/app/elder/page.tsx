"use client";

import { useCallback } from "react";
import Link from "next/link";
import { CheckCircle2, ChevronRight, HelpCircle, Pill, ShieldAlert, TriangleAlert, type LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth/AuthContext";
import { useOwnElderId } from "@/hooks/useOwnElderId";
import { useFetch } from "@/hooks/useFetch";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { ElderApi, MedicationApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { AsyncView } from "@/components/ui/AsyncView";
import { TelemetryCard } from "@/components/domain/TelemetryCard";
import { EmergencyCard } from "@/components/domain/EmergencyCard";
import { DoseList, type DoseRow } from "@/components/domain/DoseList";
import { Card, CardHeader } from "@/components/ui/Card";
import { Spinner } from "@/components/ui/Spinner";
import { useToast } from "@/components/ui/Toast";
import { computeElderStatus, type ElderStatusTone } from "@/lib/elderStatus";
import { isToday } from "@/lib/labels";
import type { ElderDashboard } from "@/types/api";

const STATUS_TONE: Record<ElderStatusTone, { box: string; icon: LucideIcon; iconClass: string }> = {
  emergency: { box: "border-emergency/30 bg-emergency-light", icon: ShieldAlert, iconClass: "text-emergency" },
  attention: { box: "border-warning/30 bg-warning-light/70", icon: TriangleAlert, iconClass: "text-warning" },
  unknown: { box: "border-neutral-300 bg-neutral-100", icon: HelpCircle, iconClass: "text-neutral-600" },
  ok: { box: "border-success/20 bg-success-light/60", icon: CheckCircle2, iconClass: "text-success" },
};

function greetingForNow(): string {
  const hour = new Date().getHours(); // device-local time, used only for a greeting
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

/**
 * Elder home. Answers three questions, in this order:
 * 1. Is my wearable reporting, and how fresh are the readings?
 * 2. What do I need to do today (medicine)?
 * 3. How do I get help, and what happens when I do?
 */
export default function ElderHomePage() {
  const { user } = useAuth();
  const { elderId, isLoading: elderLoading } = useOwnElderId();

  if (elderLoading || !elderId) {
    return (
      <div className="flex justify-center py-16" role="status" aria-label="Loading">
        <Spinner size="lg" className="text-primary" />
      </div>
    );
  }
  return <ElderHomeContent elderId={elderId} greetingName={user?.name?.split(" ")[0] ?? "there"} />;
}

function ElderHomeContent({ elderId, greetingName }: { elderId: string; greetingName: string }) {
  const { data, isLoading, error, reload } = useFetch<ElderDashboard>(() => ElderApi.elderDashboard(elderId), [elderId]);
  const { showToast } = useToast();
  const refresh = useCallback(() => reload(), [reload]);
  useRealtimeEvent("telemetry.updated", refresh);
  useRealtimeEvent("alert.created", refresh);
  useRealtimeEvent("alert.updated", refresh);
  useRealtimeEvent("alert.acknowledged", refresh);
  useRealtimeEvent("alert.resolved", refresh);
  useRealtimeEvent("device.updated", refresh);
  useRealtimeEvent("medication.updated", refresh);

  async function confirm(dose: DoseRow) {
    try {
      await MedicationApi.confirm(dose.medicationId, dose.id);
      showToast(`${dose.medicationName ?? "Medicine"} recorded as taken.`, "success");
      reload();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not record it. Please try again.", "error");
    }
  }

  const today = new Date().toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" });

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <div>
        <p className="text-body text-neutral-600">
          {greetingForNow()} · {today}
        </p>
        <h1 className="text-elder-heading text-neutral-900">{greetingName}</h1>
      </div>

      <AsyncView data={data} isLoading={isLoading} error={error} onRetry={reload}>
        {(dashboard) => {
          const emergencies = dashboard.activeAlerts.filter((a) => a.severity === "EMERGENCY");
          const status = computeElderStatus(dashboard);
          const tone = STATUS_TONE[status.tone];
          const todays = (dashboard.upcomingMedications as DoseRow[]).filter((d) => isToday(d.scheduledFor));
          const pendingToday = todays.filter((d) => d.status !== "TAKEN" && d.status !== "DELAYED");

          return (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
              <div className="flex flex-col gap-5">
                {emergencies.map((alert) => (
                  <EmergencyCard key={alert.id} alert={alert} viewHref="/elder/emergency" />
                ))}
                {status.tone !== "emergency" && (
                  <div role="status" aria-live="polite" className={`flex items-start gap-3 rounded-container border px-4 py-4 ${tone.box}`}>
                    <tone.icon className={`mt-1 h-6 w-6 shrink-0 ${tone.iconClass}`} strokeWidth={2.25} aria-hidden="true" />
                    <div>
                      <p className="text-elder-body font-semibold text-neutral-900">{status.title}</p>
                      <p className="text-body text-neutral-700">{status.detail}</p>
                    </div>
                  </div>
                )}

                <Card>
                  <CardHeader
                    title="Today's medicine"
                    icon={Pill}
                    subtitle={
                      todays.length === 0
                        ? undefined
                        : pendingToday.length === 0
                          ? "All of today's doses are recorded."
                          : `${pendingToday.length} still to take today`
                    }
                  />
                  {todays.length === 0 ? (
                    <p className="text-elder-body text-neutral-600">No medicine is scheduled for today.</p>
                  ) : (
                    <DoseList doses={todays} onConfirm={confirm} large showMedication />
                  )}
                  <Link
                    href="/elder/medications"
                    className="mt-3 inline-flex min-h-touch items-center gap-1 text-body font-semibold text-primary hover:underline"
                  >
                    All my medicine
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </Card>

                {dashboard.telemetry ? (
                  <TelemetryCard vitals={dashboard.telemetry} elderFriendly />
                ) : (
                  <Card>
                    <p className="text-elder-body text-neutral-700">No wearable is linked to your account yet. Ask your caregiver to set one up.</p>
                  </Card>
                )}
              </div>

              <aside aria-labelledby="help-heading" className="flex flex-col gap-4 lg:sticky lg:top-6 lg:self-start">
                <Card className="border-emergency/20">
                  <h2 id="help-heading" className="text-section-heading text-neutral-900">
                    Need help?
                  </h2>
                  <Link
                    href="/elder/emergency"
                    className="mt-3 flex min-h-[64px] items-center justify-center gap-3 rounded-container bg-emergency px-5 text-elder-body font-bold text-white shadow-xs transition-colors hover:bg-emergency-hover focus-visible:ring-2 focus-visible:ring-emergency focus-visible:ring-offset-2"
                  >
                    <ShieldAlert className="h-6 w-6" aria-hidden="true" />
                    Get help now
                  </Link>
                  <ol className="mt-4 flex list-decimal flex-col gap-1.5 pl-5 text-body text-neutral-700">
                    <li>Your caregiver is alerted in the app (and by SMS when SMS is set up).</li>
                    <li>If they do not respond within 1 minute, your trusted contacts are alerted.</li>
                    <li>GCA does not call an ambulance. For urgent medical help, call 112.</li>
                  </ol>
                </Card>
              </aside>
            </div>
          );
        }}
      </AsyncView>
    </div>
  );
}
