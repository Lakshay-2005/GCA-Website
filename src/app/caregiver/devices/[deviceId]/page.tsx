"use client";

import { useState } from "react";
import { LinkIcon, Unlink, Watch, Wifi } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { DeviceApi, ElderApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { AsyncView } from "@/components/ui/AsyncView";
import { Card, CardHeader } from "@/components/ui/Card";
import { DeviceFreshnessBadge } from "@/components/ui/StatusIndicator";
import { Select } from "@/components/ui/Select";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { timeAgo } from "@/lib/utils";
import type { DeviceView, ElderSummary } from "@/types/api";

/** docs/13 §25 Device Details. Battery percentage intentionally omitted — not part of current hardware telemetry. */
export default function CaregiverDeviceDetailsPage({ params }: { params: { deviceId: string } }) {
  const { deviceId } = params;
  const { data: device, isLoading, error, reload } = useFetch<DeviceView>(() => DeviceApi.get(deviceId), [deviceId]);
  const { data: elders } = useFetch<ElderSummary[]>(() => ElderApi.list(), []);
  const { showToast } = useToast();
  const [elderId, setElderId] = useState("");
  const [channelId, setChannelId] = useState("");
  const [isAssigning, setIsAssigning] = useState(false);

  async function handleAssign() {
    setIsAssigning(true);
    try {
      await DeviceApi.assign(deviceId, { elderId, telemetrySource: { type: "THINGSPEAK", channelId } });
      showToast("Device assigned.", "success");
      reload();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not assign device.", "error");
    } finally {
      setIsAssigning(false);
    }
  }

  async function handleUnassign() {
    try {
      await DeviceApi.unassign(deviceId);
      showToast("Device unassigned.", "success");
      reload();
    } catch {
      showToast("Could not unassign device.", "error");
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-page-heading text-neutral-900">Device</h1>

      <AsyncView data={device} isLoading={isLoading} error={error} onRetry={reload}>
        {(deviceData) => (
          <>
            <Card>
              <CardHeader title={deviceData.deviceIdentifier} icon={Watch} action={<DeviceFreshnessBadge freshness={deviceData.freshness} />} />
              <div className="grid grid-cols-2 gap-3 text-secondary text-neutral-700">
                <p>Status: <span className="font-medium text-neutral-900">{deviceData.status}</span></p>
                <p className="flex items-center gap-1.5">
                  <Wifi className="h-3.5 w-3.5 text-neutral-400" strokeWidth={2} aria-hidden="true" />
                  {deviceData.lastWifiRssi ?? "—"} dBm
                </p>
                <p>Last telemetry: {timeAgo(deviceData.lastTelemetryAt)}</p>
                <p>Elder: {deviceData.elderId ?? "Unassigned"}</p>
              </div>
            </Card>

            {deviceData.elderId ? (
              <Button variant="destructive" onClick={handleUnassign} className="self-start">
                <Unlink className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                Unassign Device
              </Button>
            ) : (
              <Card>
                <CardHeader title="Assign to Elder" icon={LinkIcon} />
                <div className="flex flex-col gap-4">
                  <Select
                    label="Elder"
                    value={elderId}
                    onChange={(e) => setElderId(e.target.value)}
                    options={[{ value: "", label: "Select an elder" }, ...(elders?.map((e) => ({ value: e.id, label: e.name })) ?? [])]}
                  />
                  <Input label="ThingSpeak Channel ID" required value={channelId} onChange={(e) => setChannelId(e.target.value)} />
                  <Button variant="primary" onClick={handleAssign} isLoading={isAssigning} disabled={!elderId || !channelId} className="self-start">
                    Assign Device
                  </Button>
                </div>
              </Card>
            )}
          </>
        )}
      </AsyncView>
    </div>
  );
}
