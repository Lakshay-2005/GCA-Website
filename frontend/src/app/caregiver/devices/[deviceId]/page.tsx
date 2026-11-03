"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Ban, CheckCircle2, FlaskConical, LinkIcon, Pencil, Trash2, Unlink, Watch, Wifi } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { useLiveDevice } from "@/hooks/useLiveDevice";
import { DeviceApi, ElderApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { AsyncView } from "@/components/ui/AsyncView";
import { Card, CardHeader } from "@/components/ui/Card";
import { DeviceFreshnessBadge } from "@/components/ui/StatusIndicator";
import { Select } from "@/components/ui/Select";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";
import { timeAgo } from "@/lib/utils";
import type { DeviceView, ElderSummary } from "@/types/api";

/** docs/13 §25 Device Details. Battery percentage intentionally omitted — not part of current hardware telemetry. */
export default function CaregiverDeviceDetailsPage({ params }: { params: { deviceId: string } }) {
  const { deviceId } = params;
  const router = useRouter();
  const { data: device, isLoading, error, reload } = useFetch<DeviceView>(() => DeviceApi.get(deviceId), [deviceId]);
  useLiveDevice(reload);
  const { data: elders } = useFetch<ElderSummary[]>(() => ElderApi.list(), []);
  const { showToast } = useToast();
  const [elderId, setElderId] = useState("");
  const [channelId, setChannelId] = useState("");
  const [readApiKey, setReadApiKey] = useState("");
  const [isAssigning, setIsAssigning] = useState(false);
  const [unassignOpen, setUnassignOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  async function handleAssign() {
    setIsAssigning(true);
    try {
      await DeviceApi.assign(deviceId, {
        elderId,
        telemetrySource: { type: "THINGSPEAK", channelId: channelId.trim(), ...(readApiKey.trim() ? { readApiKey: readApiKey.trim() } : {}) },
      });
      setReadApiKey("");
      showToast("Device assigned.", "success");
      reload();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not assign device.", "error");
    } finally {
      setIsAssigning(false);
    }
  }

  async function toggleEnabled(deviceData: DeviceView) {
    const next = deviceData.status === "DISABLED" ? "ACTIVE" : "DISABLED";
    try {
      await DeviceApi.setStatus(deviceId, next);
      showToast(next === "DISABLED" ? "Device disabled." : "Device enabled.", "success");
      reload();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not update device status.", "error");
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-page-heading text-neutral-900">Device</h1>

      <AsyncView data={device} isLoading={isLoading} error={error} onRetry={reload}>
        {(deviceData) => (
          <>
            <Card>
              <CardHeader
                title={deviceData.deviceIdentifier}
                icon={Watch}
                action={<DeviceFreshnessBadge freshness={deviceData.freshness} />}
              />
              <div className="grid grid-cols-2 gap-3 text-secondary text-neutral-700">
                <p>
                  Status: <span className="font-medium text-neutral-900">{deviceData.status}</span>
                </p>
                <p className="flex items-center gap-1.5">
                  <Wifi className="h-3.5 w-3.5 text-neutral-400" strokeWidth={2} aria-hidden="true" />
                  {deviceData.lastWifiRssi ?? "—"} dBm
                </p>
                <p>Last telemetry: {timeAgo(deviceData.lastTelemetryAt)}</p>
                <p>Firmware: {deviceData.firmwareVersion ?? "—"}</p>
                <p>Elder: {elders?.find((e) => e.id === deviceData.elderId)?.name ?? (deviceData.elderId ? "Linked elder" : "Unassigned")}</p>
                {deviceData.lastTelemetrySimulated && <p className="col-span-2 font-medium text-info">Latest reading is SIMULATED (development mode).</p>}
              </div>

              {deviceData.telemetrySource && (
                <div className="mt-4 grid grid-cols-1 gap-2 border-t border-neutral-100 pt-4 text-secondary text-neutral-700 sm:grid-cols-2">
                  <p>
                    ThingSpeak channel: <span className="font-mono text-neutral-900">{deviceData.telemetrySource.channelId}</span>
                  </p>
                  <p>Read key: {deviceData.telemetrySource.hasReadApiKey ? "configured (hidden)" : "none (public channel or global key)"}</p>
                  <p>
                    Last poll: {deviceData.telemetrySource.lastPolledAt ? timeAgo(deviceData.telemetrySource.lastPolledAt) : "never"}
                    {deviceData.telemetrySource.lastPollStatus && ` · ${deviceData.telemetrySource.lastPollStatus.replace(/_/g, " ")}`}
                  </p>
                  <p>Polling mode: {deviceData.telemetryMode === "mock" ? "mock (simulated data)" : "ThingSpeak"}</p>
                  {deviceData.telemetrySource.lastPollError && (
                    <p role="alert" className="col-span-full text-warning">
                      {deviceData.telemetrySource.lastPollError}
                    </p>
                  )}
                </div>
              )}

              <div className="mt-4 flex flex-wrap gap-2 border-t border-neutral-100 pt-4">
                <Button variant="secondary" size="sm" onClick={() => setEditOpen(true)}>
                  <Pencil className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                  Edit Metadata
                </Button>
                <Button variant="secondary" size="sm" onClick={() => toggleEnabled(deviceData)}>
                  {deviceData.status === "DISABLED" ? (
                    <CheckCircle2 className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                  ) : (
                    <Ban className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                  )}
                  {deviceData.status === "DISABLED" ? "Enable" : "Disable"}
                </Button>
                {!deviceData.elderId && (
                  <Button variant="destructive" size="sm" onClick={() => setDeleteOpen(true)}>
                    <Trash2 className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                    Delete Device
                  </Button>
                )}
              </div>
            </Card>

            {deviceData.elderId ? (
              <Button variant="destructive" onClick={() => setUnassignOpen(true)} className="self-start">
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
                  <Input
                    label="ThingSpeak channel ID"
                    required
                    inputMode="numeric"
                    value={channelId}
                    onChange={(e) => setChannelId(e.target.value)}
                    hint="The numeric ID shown on the channel page (not an API key)."
                    error={channelId && deviceData.telemetryMode === "thingspeak" && !/^\d+$/.test(channelId.trim()) ? "Channel IDs are numbers." : undefined}
                  />
                  <Input
                    label="Read API key (private channels only)"
                    type="password"
                    autoComplete="off"
                    value={readApiKey}
                    onChange={(e) => setReadApiKey(e.target.value)}
                    hint="Stored on the server and never shown again. Never enter the device WRITE key here."
                  />
                  <Button variant="primary" onClick={handleAssign} isLoading={isAssigning} disabled={!elderId || !channelId.trim()} className="self-start">
                    Assign Device
                  </Button>
                </div>
              </Card>
            )}

            {deviceData.elderId && deviceData.telemetryMode === "mock" && <SimulateTelemetryCard deviceId={deviceId} onApplied={reload} />}

            <EditDeviceModal isOpen={editOpen} device={deviceData} onClose={() => setEditOpen(false)} onSaved={reload} />

            <ConfirmDialog
              isOpen={unassignOpen}
              onClose={() => setUnassignOpen(false)}
              title="Unassign this device?"
              confirmLabel="Unassign"
              description="The elder will stop receiving telemetry-based monitoring from this device until it (or another device) is reassigned. Historical telemetry and alerts already recorded are kept."
              onConfirm={async () => {
                try {
                  await DeviceApi.unassign(deviceId);
                  showToast("Device unassigned.", "success");
                  reload();
                } catch (err) {
                  showToast(err instanceof ApiClientError ? err.message : "Could not unassign device.", "error");
                  throw err;
                }
              }}
            />

            <ConfirmDialog
              isOpen={deleteOpen}
              onClose={() => setDeleteOpen(false)}
              title="Delete this device?"
              confirmLabel="Delete Device"
              description="This permanently removes the device registration. Only devices with no telemetry or alert history can be deleted — devices with history should be disabled instead."
              onConfirm={async () => {
                try {
                  await DeviceApi.remove(deviceId);
                  showToast("Device deleted.", "success");
                  router.push("/caregiver/devices");
                } catch (err) {
                  showToast(err instanceof ApiClientError ? err.message : "Could not delete this device.", "error");
                  throw err;
                }
              }}
            />
          </>
        )}
      </AsyncView>
    </div>
  );
}

function EditDeviceModal({
  isOpen,
  device,
  onClose,
  onSaved,
}: {
  isOpen: boolean;
  device: DeviceView;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [firmwareVersion, setFirmwareVersion] = useState(device.firmwareVersion ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { showToast } = useToast();

  async function handleSubmit() {
    setError(null);
    setIsSubmitting(true);
    try {
      await DeviceApi.update(device.id, { firmwareVersion: firmwareVersion || undefined });
      showToast("Device updated.", "success");
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not save changes.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Edit Device Metadata"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleSubmit} isLoading={isSubmitting}>
            Save Changes
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input label="Firmware Version" value={firmwareVersion} onChange={(e) => setFirmwareVersion(e.target.value)} placeholder="e.g. 1.2.0" />
        {error && <p className="text-secondary text-emergency">{error}</p>}
      </div>
    </Modal>
  );
}

/**
 * Dev/demo-only panel (docs/16 §20): lets a caregiver push a hand-picked telemetry
 * sample through the real ingestion pipeline — same alert/escalation/dashboard
 * path as the mock poller — without waiting for hardware or the random walk.
 * Only rendered when the backend is running in TELEMETRY_MODE=mock.
 */
function SimulateTelemetryCard({ deviceId, onApplied }: { deviceId: string; onApplied: () => void }) {
  const [heartRate, setHeartRate] = useState("72");
  const [spo2, setSpo2] = useState("97");
  const [wifiRssi, setWifiRssi] = useState("-55");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { showToast } = useToast();

  async function apply(fallStatus: boolean) {
    setIsSubmitting(true);
    try {
      await DeviceApi.simulate(deviceId, {
        heartRate: heartRate ? Number(heartRate) : undefined,
        spo2: spo2 ? Number(spo2) : undefined,
        wifiRssi: wifiRssi ? Number(wifiRssi) : undefined,
        fallStatus,
      });
      showToast(fallStatus ? "Simulated fall event applied." : "Simulated telemetry applied.", "success");
      onApplied();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not apply simulated telemetry.", "error");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Simulate telemetry"
        icon={FlaskConical}
        subtitle="TELEMETRY_MODE=mock only. Readings and falls created here are labelled SIMULATED everywhere and may page the caregiver (simulated SMS)."
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Input label="Heart Rate (BPM)" type="number" value={heartRate} onChange={(e) => setHeartRate(e.target.value)} />
        <Input label="SpO₂ (%)" type="number" value={spo2} onChange={(e) => setSpo2(e.target.value)} />
        <Input label="Wi-Fi RSSI (dBm)" type="number" value={wifiRssi} onChange={(e) => setWifiRssi(e.target.value)} />
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="primary" size="sm" onClick={() => apply(false)} isLoading={isSubmitting}>
          Apply Reading
        </Button>
        <Button variant="destructive" size="sm" onClick={() => apply(true)} isLoading={isSubmitting}>
          Simulate Fall Event
        </Button>
      </div>
    </Card>
  );
}
