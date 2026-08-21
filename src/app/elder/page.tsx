"use client";

import { useCallback } from "react";
import Link from "next/link";
import { CheckCircle2, ChevronRight, Mic, Pill, ShieldAlert } from "lucide-react";
import { useAuth } from "@/lib/auth/AuthContext";
import { useOwnElderId } from "@/hooks/useOwnElderId";
import { useFetch } from "@/hooks/useFetch";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { ElderApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { TelemetryCard } from "@/components/domain/TelemetryCard";
import { EmergencyCard } from "@/components/domain/EmergencyCard";
import { Card, CardHeader } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/Spinner";
import { DOSE_STATUS_META } from "@/lib/severity";
import { formatTime } from "@/lib/utils";
import type { ElderDashboard } from "@/types/api";

function greetingForNow(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

/** docs/13 §9 Elder Home — answers "Am I okay? What do I need to do? How do I get help?" */
export default function ElderHomePage() {
  const { user } = useAuth();
  const { elderId, isLoading: elderLoading } = useOwnElderId();

  if (elderLoading || !elderId) {
    return (
      <div className="flex justify-center py-16">
        <Spinner size="lg" className="text-primary" />
      </div>
    );
  }

  return <ElderHomeContent elderId={elderId} greetingName={user?.name?.split(" ")[0] ?? "there"} />;
}

function ElderHomeContent({ elderId, greetingName }: { elderId: string; greetingName: string }) {
  const { data, isLoading, error, reload } = useFetch<ElderDashboard>(() => ElderApi.elderDashboard(elderId), [elderId]);
  useRealtimeEvent("telemetry.updated", useCallback(() => reload(), [reload]));
  useRealtimeEvent("alert.created", useCallback(() => reload(), [reload]));

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-4">
      <div>
        <p className="text-secondary font-medium text-neutral-500">{greetingForNow()}</p>
        <h1 className="text-elder-heading text-neutral-900">{greetingName}</h1>
      </div>

      <AsyncView data={data} isLoading={isLoading} error={error} onRetry={reload}>
        {(dashboard) => {
          const emergencies = dashboard.activeAlerts.filter((a) => a.severity === "EMERGENCY");
          const isAllClear = emergencies.length === 0;

          return (
            <>
              {isAllClear ? (
                <div className="flex items-center gap-3 rounded-container border border-success/20 bg-success-light/60 px-4 py-3.5">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-success" strokeWidth={2.25} aria-hidden="true" />
                  <p className="text-elder-body font-medium text-neutral-800">You&apos;re all set today.</p>
                </div>
              ) : (
                emergencies.map((alert) => <EmergencyCard key={alert.id} alert={alert} viewHref="/elder/emergency" />)
              )}

              {dashboard.telemetry ? (
                <TelemetryCard vitals={dashboard.telemetry} elderFriendly />
              ) : (
                <Card>
                  <p className="text-elder-body text-neutral-600">No device information available yet.</p>
                </Card>
              )}

              {dashboard.upcomingMedications[0] && (
                <Card>
                  <CardHeader
                    title="Next Medicine"
                    icon={Pill}
                    action={
                      <Badge
                        icon={DOSE_STATUS_META[dashboard.upcomingMedications[0].status].icon}
                        label={DOSE_STATUS_META[dashboard.upcomingMedications[0].status].label}
                        className={DOSE_STATUS_META[dashboard.upcomingMedications[0].status].badgeClass}
                      />
                    }
                  />
                  <p className="text-elder-body font-semibold text-neutral-900">{dashboard.upcomingMedications[0].medicationName}</p>
                  <p className="text-secondary text-neutral-500">{formatTime(dashboard.upcomingMedications[0].scheduledFor)}</p>
                  <Link href="/elder/medications">
                    <Button variant="secondary" size="elder" fullWidth className="mt-3">
                      View Medicine
                      <ChevronRight className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
                    </Button>
                  </Link>
                </Card>
              )}

              <div className="grid grid-cols-2 gap-3">
                <Link href="/elder/voice">
                  <Button variant="primary" size="elder" fullWidth>
                    <Mic className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
                    Voice
                  </Button>
                </Link>
                <Link href="/elder/emergency">
                  <Button variant="emergency" size="elder" fullWidth>
                    <ShieldAlert className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
                    Get Help
                  </Button>
                </Link>
              </div>
            </>
          );
        }}
      </AsyncView>
    </div>
  );
}
