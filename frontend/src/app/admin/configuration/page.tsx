"use client";

import { Bell, Mic, Settings2, TriangleAlert, Wifi } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { AdminApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { Card, CardHeader } from "@/components/ui/Card";
import type { SystemConfiguration } from "@/types/api";

/** docs/13 §34 Administrator Configuration. Read-only: values are environment-driven, not DB-backed. */
export default function AdminConfigurationPage() {
  const { data, isLoading, error, reload } = useFetch<SystemConfiguration>(() => AdminApi.configuration(), []);

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-page-heading text-neutral-900">Configuration</h1>
      <p className="text-secondary text-neutral-500">
        These values are set through backend environment configuration. Changing them requires updating the deployment environment.
      </p>

      <AsyncView data={data} isLoading={isLoading} error={error} onRetry={reload} emptyIcon={Settings2}>
        {(config) => (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Card>
              <CardHeader title="Alert Escalation" icon={TriangleAlert} />
              <Row label="Caregiver acknowledgement timeout" value={`${config.alerts.caregiverAckTimeoutMs / 1000}s`} />
              <Row label="Trusted contact escalation timeout" value={`${config.alerts.trustedContactEscalationTimeoutMs / 1000}s`} />
            </Card>
            <Card>
              <CardHeader title="Telemetry" icon={Wifi} />
              <Row label="ThingSpeak poll interval" value={`${config.telemetry.thingSpeakPollIntervalMs / 1000}s`} />
              <Row label="Device stale threshold" value={`${config.telemetry.deviceStaleThresholdMs / 1000}s`} />
              <Row label="Device offline threshold" value={`${config.telemetry.deviceOfflineThresholdMs / 1000}s`} />
            </Card>
            <Card>
              <CardHeader title="Voice" icon={Mic} />
              <Row label="Provider" value={config.voice.provider} />
              <Row label="Languages" value={config.voice.supportedLanguages.join(", ")} />
            </Card>
            <Card>
              <CardHeader title="Notifications" icon={Bell} />
              <Row label="Email provider" value={config.notifications.emailProvider} />
              <Row label="SMS provider" value={config.notifications.smsProvider} />
            </Card>
          </div>
        )}
      </AsyncView>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between border-t border-neutral-100 py-2 text-secondary text-neutral-700 first:border-0 first:pt-0">
      <span className="text-neutral-500">{label}</span>
      <span className="font-medium text-neutral-900">{value}</span>
    </div>
  );
}
