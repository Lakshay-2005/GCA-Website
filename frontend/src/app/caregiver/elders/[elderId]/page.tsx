"use client";

import Link from "next/link";
import { Activity, CheckCircle2, ClipboardList, FileText, Pill, UserRound } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { ElderApi, AlertApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { Card, CardHeader } from "@/components/ui/Card";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { AlertCard } from "@/components/domain/AlertCard";
import type { Alert, ElderSummary } from "@/types/api";

/** docs/13 §17 Caregiver Elder Details — Overview section with links to Monitoring/Medications/Reports/Device/Profile. */
export default function CaregiverElderDetailsPage({ params }: { params: { elderId: string } }) {
  const { elderId } = params;
  const { data: elder, isLoading, error, reload } = useFetch<ElderSummary>(() => ElderApi.get(elderId), [elderId]);
  const { data: alerts } = useFetch<Alert[]>(() => AlertApi.list({ elderId, page: 1, limit: 5 }), [elderId]);

  return (
    <div className="flex flex-col gap-5">
      <AsyncView data={elder} isLoading={isLoading} error={error} onRetry={reload}>
        {(elderData) => (
          <>
            <div className="flex items-center gap-3.5">
              <Avatar name={elderData.name} size="lg" />
              <div>
                <h1 className="text-page-heading text-neutral-900">{elderData.name}</h1>
                <p className="text-secondary text-neutral-500">{elderData.email}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Link href={`/caregiver/elders/${elderId}/monitoring`}>
                <Button variant="secondary" fullWidth>
                  <Activity className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                  Monitoring
                </Button>
              </Link>
              <Link href={`/caregiver/elders/${elderId}/medications`}>
                <Button variant="secondary" fullWidth>
                  <Pill className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                  Medication
                </Button>
              </Link>
              <Link href={`/caregiver/reports?elderId=${elderId}`}>
                <Button variant="secondary" fullWidth>
                  <FileText className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                  Reports
                </Button>
              </Link>
              <Link href={`/caregiver/elders/${elderId}/profile`}>
                <Button variant="secondary" fullWidth>
                  <UserRound className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                  Profile
                </Button>
              </Link>
            </div>

            {elderData.medicalHistory && (
              <Card>
                <CardHeader title="Medical History" icon={ClipboardList} />
                <p className="text-body text-neutral-700">{elderData.medicalHistory}</p>
              </Card>
            )}

            <div>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-section-heading text-neutral-900">Recent Alerts</h2>
                <Link href={`/caregiver/alerts?elderId=${elderId}`} className="text-secondary font-semibold text-primary">
                  View all
                </Link>
              </div>
              {alerts && alerts.length > 0 ? (
                <div className="flex flex-col gap-3">
                  {alerts.map((alert) => (
                    <AlertCard key={alert.id} alert={alert} href={`/caregiver/alerts/${alert.id}`} />
                  ))}
                </div>
              ) : (
                <Card className="flex items-center gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-success" strokeWidth={2.25} aria-hidden="true" />
                  <p className="text-body text-neutral-600">No recent alerts.</p>
                </Card>
              )}
            </div>
          </>
        )}
      </AsyncView>
    </div>
  );
}
