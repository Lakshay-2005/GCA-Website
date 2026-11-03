"use client";

import { useCallback } from "react";
import Link from "next/link";
import { Activity, ChevronRight, ClipboardList, FileText, Inbox, Pill, UserRound, type LucideIcon } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { useLiveDevice } from "@/hooks/useLiveDevice";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { AlertApi, ElderApi, MedicationApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { AsyncView } from "@/components/ui/AsyncView";
import { Card, CardHeader } from "@/components/ui/Card";
import { Avatar } from "@/components/ui/Avatar";
import { PageHeader } from "@/components/ui/PageHeader";
import { useToast } from "@/components/ui/Toast";
import { TelemetryCard } from "@/components/domain/TelemetryCard";
import { AlertQueue } from "@/components/domain/AlertQueue";
import { DoseList, type DoseRow } from "@/components/domain/DoseList";
import { isToday } from "@/lib/labels";
import type { Alert, ElderDashboard, ElderSummary } from "@/types/api";

function NavTile({ href, icon: Icon, label, hint }: { href: string; icon: LucideIcon; label: string; hint: string }) {
  return (
    <Link href={href} className="flex min-h-touch items-center gap-3 rounded-card border border-neutral-200 bg-surface px-4 py-3 hover:bg-neutral-100/70">
      <Icon className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-body font-semibold text-neutral-900">{label}</span>
        <span className="block text-caption text-neutral-600">{hint}</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-neutral-400" aria-hidden="true" />
    </Link>
  );
}

/** One elder at a glance: open alerts (actionable), live readings with freshness, today's doses, and where to go next. */
export default function CaregiverElderDetailsPage({ params }: { params: { elderId: string } }) {
  const { elderId } = params;
  const elder = useFetch<ElderSummary>(() => ElderApi.get(elderId), [elderId]);
  const dash = useFetch<ElderDashboard>(() => ElderApi.elderDashboard(elderId), [elderId]);
  const alerts = useFetch<Alert[]>(() => AlertApi.list({ elderId, open: true, limit: 20 }), [elderId]);
  const { showToast } = useToast();
  const refresh = useCallback(() => {
    dash.reload();
    alerts.reload();
  }, [dash, alerts]);
  useRealtimeEvent("telemetry.updated", refresh);
  useRealtimeEvent("alert.created", refresh);
  useRealtimeEvent("alert.updated", refresh);
  useRealtimeEvent("alert.acknowledged", refresh);
  useRealtimeEvent("alert.resolved", refresh);
  useRealtimeEvent("medication.updated", refresh);
  useLiveDevice(dash.reload);

  async function confirm(dose: DoseRow) {
    try {
      await MedicationApi.confirm(dose.medicationId, dose.id);
      showToast("Dose recorded as taken (by you).", "success");
      dash.reload();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not record the dose.", "error");
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <AsyncView data={elder.data} isLoading={elder.isLoading} error={elder.error} onRetry={elder.reload}>
        {(e) => (
          <PageHeader
            back={{ href: "/caregiver/elders", label: "Elders" }}
            title={
              <span className="flex items-center gap-3">
                <Avatar name={e.name} />
                {e.name}
              </span>
            }
            description={[e.email, e.timezone && `Timezone ${e.timezone}`].filter(Boolean).join(" · ")}
          />
        )}
      </AsyncView>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex flex-col gap-6">
          <section aria-labelledby="open-alerts">
            <h2 id="open-alerts" className="mb-2.5 text-section-heading text-neutral-900">
              Open alerts
            </h2>
            <Card padding="none" className="overflow-hidden">
              {!alerts.data ? (
                <p className="p-4 text-secondary text-neutral-500">{alerts.error ?? "Loading…"}</p>
              ) : alerts.data.length === 0 ? (
                <p className="flex items-center gap-2 p-4 text-body text-neutral-700">
                  <Inbox className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                  No open alerts for this elder.
                </p>
              ) : (
                <AlertQueue alerts={alerts.data} hrefBase="/caregiver/alerts" onChanged={refresh} />
              )}
            </Card>
          </section>

          {dash.data && (
            <section aria-labelledby="today-doses">
              <Card>
                <CardHeader title="Today's doses" icon={Pill} subtitle="Times shown in your browser's timezone" />
                {dash.data.upcomingMedications.filter((d) => isToday(d.scheduledFor)).length === 0 ? (
                  <p className="text-body text-neutral-600" id="today-doses">
                    No doses scheduled today.
                  </p>
                ) : (
                  <DoseList doses={(dash.data.upcomingMedications as DoseRow[]).filter((d) => isToday(d.scheduledFor))} onConfirm={confirm} showMedication />
                )}
              </Card>
            </section>
          )}

          {elder.data?.medicalHistory && (
            <Card>
              <CardHeader title="Medical history" icon={ClipboardList} />
              <p className="whitespace-pre-line text-body text-neutral-800">{elder.data.medicalHistory}</p>
            </Card>
          )}
        </div>

        <div className="flex flex-col gap-4">
          {dash.data?.telemetry ? (
            <TelemetryCard vitals={dash.data.telemetry} />
          ) : (
            dash.data && (
              <Card>
                <p className="text-body text-neutral-700">No wearable is assigned to this elder.</p>
                <Link href="/caregiver/devices" className="mt-2 inline-flex min-h-touch items-center text-secondary font-semibold text-primary">
                  Assign a device
                </Link>
              </Card>
            )
          )}
          <nav aria-label="Elder sections" className="flex flex-col gap-2">
            <NavTile href={`/caregiver/elders/${elderId}/monitoring`} icon={Activity} label="Monitoring" hint="Readings history and wearable status" />
            <NavTile href={`/caregiver/elders/${elderId}/medications`} icon={Pill} label="Medication" hint="Schedules, edits and adherence" />
            <NavTile href={`/caregiver/reports?elderId=${elderId}`} icon={FileText} label="Reports" hint="Generate and open reports" />
            <NavTile href={`/caregiver/elders/${elderId}/profile`} icon={UserRound} label="Profile, contacts & sharing" hint="Details, trusted contacts, consent" />
          </nav>
        </div>
      </div>
    </div>
  );
}
