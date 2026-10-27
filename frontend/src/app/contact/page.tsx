"use client";

import { useCallback } from "react";
import Link from "next/link";
import { CheckCircle2, ChevronRight, Eye, EyeOff, Siren, UsersRound } from "lucide-react";
import { useAuth } from "@/lib/auth/AuthContext";
import { useFetch } from "@/hooks/useFetch";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { ElderApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { Avatar } from "@/components/ui/Avatar";
import { ALERT_STATUS_LABEL, ALERT_TYPE_LABEL, alertStage, dayTime, isAlertOpen } from "@/lib/labels";
import type { TrustedContactDashboardEntry } from "@/types/api";

/**
 * Trusted-contact home: for each linked elder, is there an emergency I should
 * respond to, what stage is it at, and what have I been given access to.
 * Only consented information is ever returned by the backend.
 */
export default function ContactDashboardPage() {
  const { user } = useAuth();
  const { data, isLoading, error, reload } = useFetch<TrustedContactDashboardEntry[]>(() => ElderApi.trustedContactDashboard(), []);
  const refresh = useCallback(() => reload(), [reload]);
  useRealtimeEvent("alert.created", refresh);
  useRealtimeEvent("alert.escalated", refresh);
  useRealtimeEvent("alert.acknowledged", refresh);
  useRealtimeEvent("alert.updated", refresh);
  useRealtimeEvent("alert.resolved", refresh);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <PageHeader title={`Hello, ${user?.name?.split(" ")[0] ?? ""}`} description="You are alerted about critical and emergency events for the people below." />

      <AsyncView
        data={data}
        isLoading={isLoading}
        error={error}
        onRetry={reload}
        isEmpty={(items) => items.length === 0}
        emptyTitle="No one has added you as a trusted contact yet"
        emptyDescription="A caregiver or elder can add you using your account email."
        emptyIcon={UsersRound}
      >
        {(entries) => (
          <div className="flex flex-col gap-6">
            {entries.map((entry) => {
              const open = entry.majorAlerts.filter(isAlertOpen);
              const past = entry.majorAlerts.filter((a) => !isAlertOpen(a));
              return (
                <section key={entry.elder.id} aria-labelledby={`elder-${entry.elder.id}`} className="flex flex-col gap-3">
                  <div className="flex items-center gap-3">
                    <Avatar name={entry.elder.name} />
                    <div>
                      <h2 id={`elder-${entry.elder.id}`} className="text-section-heading text-neutral-900">
                        {entry.elder.name}
                      </h2>
                      <p className="text-secondary text-neutral-600">
                        {entry.relationshipLabel ? `Your ${entry.relationshipLabel.toLowerCase()}` : "Linked elder"}
                        {entry.isPrimaryEmergencyContact && " · you are the primary emergency contact"}
                      </p>
                    </div>
                  </div>

                  {open.length > 0 ? (
                    open.map((a) => (
                      <Card key={a.id} className="border-emergency/30 bg-emergency-light/50">
                        <div className="flex items-start gap-3">
                          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-pill bg-emergency text-white">
                            <Siren className="h-5 w-5" aria-hidden="true" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-card-heading text-neutral-900">{ALERT_TYPE_LABEL[a.type]}</p>
                            <p className="text-secondary text-neutral-700">Detected {dayTime(a.detectedAt)}</p>
                            <p className="mt-2 text-body text-neutral-900" aria-live="polite">
                              {alertStage(a)}
                            </p>
                          </div>
                        </div>
                        <Link
                          href={`/contact/alerts/${a.id}`}
                          className="mt-4 flex min-h-[52px] items-center justify-center gap-2 rounded-md bg-emergency px-4 font-semibold text-white hover:bg-emergency-hover"
                        >
                          {a.trustedContactAcknowledgedAt ? "View details" : "Respond"}
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </Link>
                      </Card>
                    ))
                  ) : (
                    <Card className="flex items-start gap-3">
                      <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden="true" />
                      <div>
                        <p className="text-body font-medium text-neutral-900">No open emergency or critical alert</p>
                        <p className="text-secondary text-neutral-600">This does not tell you how they are — only that nothing needs your response right now.</p>
                      </div>
                    </Card>
                  )}

                  <p className="flex items-center gap-2 text-secondary text-neutral-600">
                    {entry.vitalsConsent ? <Eye className="h-4 w-4" aria-hidden="true" /> : <EyeOff className="h-4 w-4" aria-hidden="true" />}
                    {entry.vitalsConsent ? "Heart-rate data is shared with you." : "Heart-rate data is not shared with you."}
                  </p>

                  {past.length > 0 && (
                    <Card padding="none">
                      <h3 className="px-4 pb-1 pt-3 text-secondary font-semibold text-neutral-700">Earlier events</h3>
                      <ul className="divide-y divide-neutral-100">
                        {past.slice(0, 5).map((a) => (
                          <li key={a.id}>
                            <Link href={`/contact/alerts/${a.id}`} className="flex min-h-touch items-center justify-between gap-3 px-4 py-2.5 hover:bg-neutral-50">
                              <span className="text-secondary text-neutral-800">
                                {ALERT_TYPE_LABEL[a.type]} · {dayTime(a.detectedAt)}
                                <span className="text-neutral-600"> · {ALERT_STATUS_LABEL[a.status]}</span>
                              </span>
                              <ChevronRight className="h-4 w-4 shrink-0 text-neutral-400" aria-hidden="true" />
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </Card>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </AsyncView>
    </div>
  );
}
