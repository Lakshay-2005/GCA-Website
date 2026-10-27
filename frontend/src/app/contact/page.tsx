"use client";

import { useCallback } from "react";
import Link from "next/link";
import { CheckCircle2, ChevronRight, ShieldCheck, UsersRound } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { ElderApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { Card, CardHeader } from "@/components/ui/Card";
import { EmergencyCard } from "@/components/domain/EmergencyCard";
import { formatDateTime } from "@/lib/utils";
import type { TrustedContactDashboardEntry } from "@/types/api";

/** docs/13 §27 Trusted Contact Dashboard — emergency/wellbeing prioritized over routine information. */
export default function ContactDashboardPage() {
  const { data, isLoading, error, reload } = useFetch<TrustedContactDashboardEntry[]>(() => ElderApi.trustedContactDashboard(), []);
  useRealtimeEvent("alert.escalated", useCallback(() => reload(), [reload]));
  useRealtimeEvent("alert.created", useCallback(() => reload(), [reload]));
  useRealtimeEvent("alert.acknowledged", useCallback(() => reload(), [reload]));
  useRealtimeEvent("alert.resolved", useCallback(() => reload(), [reload]));

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-page-heading text-neutral-900">Dashboard</h1>

      <AsyncView
        data={data}
        isLoading={isLoading}
        error={error}
        onRetry={reload}
        isEmpty={(items) => items.length === 0}
        emptyTitle="No elders linked yet"
        emptyIcon={UsersRound}
      >
        {(entries) => (
          <div className="flex flex-col gap-4">
            {entries.map((entry) => {
              const activeEmergency = entry.majorAlerts.find((a) => a.severity === "EMERGENCY" && !["RESOLVED", "CANCELLED", "FALSE_POSITIVE"].includes(a.status));
              return (
                <div key={entry.elder.id} className="flex flex-col gap-3">
                  {activeEmergency ? (
                    <EmergencyCard alert={activeEmergency} viewHref={`/contact/alerts/${activeEmergency.id}`} />
                  ) : (
                    <Card>
                      <CardHeader
                        title={entry.elder.name}
                        icon={ShieldCheck}
                        subtitle={entry.isPrimaryEmergencyContact ? "Primary emergency contact" : undefined}
                        action={
                          <span className="flex items-center gap-1.5 text-secondary font-medium text-neutral-700">
                            <CheckCircle2 className="h-4 w-4 text-success" strokeWidth={2.25} aria-hidden="true" />
                            No open emergency
                          </span>
                        }
                      />
                      <p className="text-secondary text-neutral-600">
                        You are notified about critical and emergency alerts.{" "}
                        {entry.vitalsConsent ? "You can also see heart-rate data." : "Vital signs are not shared with you."}
                      </p>
                    </Card>
                  )}
                  {entry.majorAlerts.length > 0 && (
                    <div className="pl-1">
                      <p className="mb-1.5 text-secondary font-medium text-neutral-600">Recent major events</p>
                      <div className="flex flex-col gap-1">
                        {entry.majorAlerts.slice(0, 3).map((alert) => (
                          <Link
                            key={alert.id}
                            href={`/contact/alerts/${alert.id}`}
                            className="flex items-center justify-between rounded-md px-2 py-1.5 text-secondary text-neutral-700 transition-colors hover:bg-neutral-100"
                          >
                            <span>
                              {alert.type.replace(/_/g, " ")} · {formatDateTime(alert.detectedAt)} ·{" "}
                              <span className="text-neutral-500">{alert.status.replace(/_/g, " ").toLowerCase()}</span>
                            </span>
                            <ChevronRight className="h-4 w-4 text-neutral-300" strokeWidth={2} aria-hidden="true" />
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </AsyncView>
    </div>
  );
}
