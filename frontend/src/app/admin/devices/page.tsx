"use client";

import { useState } from "react";
import { Cpu, Link as LinkIcon, Plus, Unlink } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { useLiveDevice } from "@/hooks/useLiveDevice";
import { AdminApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { AsyncView } from "@/components/ui/AsyncView";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DeviceFreshnessBadge } from "@/components/ui/StatusIndicator";
import { useToast } from "@/components/ui/Toast";
import { timeAgo } from "@/lib/utils";
import type { AdminDeviceView, AdminElderView } from "@/types/api";

const POLL_LABEL: Record<string, string> = {
  OK: "OK",
  EMPTY: "No new data",
  SIMULATED: "Simulated (mock mode)",
  ERROR: "Error",
  RATE_LIMITED: "Rate limited",
  INVALID_CHANNEL: "Invalid channel",
  AUTH_FAILED: "Read key rejected",
};

/**
 * Device infrastructure: registration, assignment to an elder with its
 * ThingSpeak channel, and live polling health. No readings are shown here.
 */
export default function AdminDevicesPage() {
  const devices = useFetch<AdminDeviceView[]>(() => AdminApi.deviceInfrastructure(), []);
  useLiveDevice(devices.reload);
  const elders = useFetch<AdminElderView[]>(() => AdminApi.elders(), []);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [assignTarget, setAssignTarget] = useState<AdminDeviceView | null>(null);
  const [unassignTarget, setUnassignTarget] = useState<AdminDeviceView | null>(null);
  const { showToast } = useToast();
  const elderName = (id: string | null) => (id ? (elders.data?.find((e) => e.elderId === id)?.name ?? "Linked elder") : null);

  async function unassign() {
    if (!unassignTarget) return;
    try {
      await AdminApi.unassignDevice(unassignTarget.id);
      showToast("Device unassigned. It no longer reports for that elder.", "success");
      devices.reload();
      elders.reload();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not unassign.", "error");
    } finally {
      setUnassignTarget(null);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Devices"
        description="Register wearables, assign them to an elder with a ThingSpeak channel, and watch polling health."
        actions={
          <Button onClick={() => setRegisterOpen(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Register device
          </Button>
        }
      />

      <AsyncView data={devices.data} isLoading={devices.isLoading} error={devices.error} onRetry={devices.reload} isEmpty={(d) => d.length === 0} emptyTitle="No devices registered" emptyIcon={Cpu}>
        {(list) => (
          <Card padding="none" className="overflow-hidden">
            <ul className="divide-y divide-neutral-200/70">
              {list.map((d) => (
                <li key={d.id} className="flex flex-col gap-3 px-4 py-4 lg:flex-row lg:items-center">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-body font-semibold text-neutral-900">{d.deviceIdentifier}</span>
                      <DeviceFreshnessBadge freshness={d.freshness} />
                      {d.status === "DISABLED" && <span className="text-caption font-semibold text-warning">Disabled</span>}
                    </div>
                    <dl className="mt-1 grid grid-cols-1 gap-x-6 gap-y-0.5 text-secondary text-neutral-700 sm:grid-cols-2 xl:grid-cols-4">
                      <div>
                        <dt className="inline text-neutral-500">Elder: </dt>
                        <dd className="inline">{elderName(d.elderId) ?? "Unassigned"}</dd>
                      </div>
                      <div>
                        <dt className="inline text-neutral-500">Last data: </dt>
                        <dd className="inline">
                          {d.lastTelemetryAt ? timeAgo(d.lastTelemetryAt) : "never"}
                          {d.lastTelemetrySimulated && " (simulated)"}
                        </dd>
                      </div>
                      <div>
                        <dt className="inline text-neutral-500">Polling: </dt>
                        <dd className="inline">
                          {d.lastPollStatus ? POLL_LABEL[d.lastPollStatus] ?? d.lastPollStatus : d.telemetrySourceType ? "Not polled yet" : "No source"}
                          {d.consecutivePollFailures ? ` · ${d.consecutivePollFailures} failures in a row` : ""}
                        </dd>
                      </div>
                      <div>
                        <dt className="inline text-neutral-500">Firmware: </dt>
                        <dd className="inline">{d.firmwareVersion ?? "unknown"}</dd>
                      </div>
                    </dl>
                    {d.lastPollError && <p className="mt-1 text-caption text-warning">{d.lastPollError}</p>}
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {d.elderId ? (
                      <Button variant="secondary" size="sm" onClick={() => setUnassignTarget(d)}>
                        <Unlink className="h-4 w-4" aria-hidden="true" />
                        Unassign
                      </Button>
                    ) : (
                      <Button size="sm" onClick={() => setAssignTarget(d)}>
                        <LinkIcon className="h-4 w-4" aria-hidden="true" />
                        Assign
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </AsyncView>

      <RegisterDeviceModal isOpen={registerOpen} onClose={() => setRegisterOpen(false)} onDone={devices.reload} />
      {assignTarget && (
        <AssignDeviceModal
          device={assignTarget}
          elders={elders.data ?? []}
          onClose={() => setAssignTarget(null)}
          onDone={() => {
            devices.reload();
            elders.reload();
          }}
        />
      )}
      <ConfirmDialog
        isOpen={Boolean(unassignTarget)}
        onClose={() => setUnassignTarget(null)}
        onConfirm={unassign}
        title="Unassign device?"
        description={`${unassignTarget?.deviceIdentifier ?? ""} will stop reporting for ${elderName(unassignTarget?.elderId ?? null) ?? "this elder"}. Fall detection from this wearable stops for them.`}
        confirmLabel="Unassign"
        tone="destructive"
      />
    </div>
  );
}

function RegisterDeviceModal({ isOpen, onClose, onDone }: { isOpen: boolean; onClose: () => void; onDone: () => void }) {
  const [identifier, setIdentifier] = useState("");
  const [firmware, setFirmware] = useState("");
  const [busy, setBusy] = useState(false);
  const { showToast } = useToast();
  async function submit() {
    setBusy(true);
    try {
      await AdminApi.registerDevice({ deviceIdentifier: identifier.trim(), firmwareVersion: firmware.trim() || undefined });
      showToast("Device registered.", "success");
      setIdentifier("");
      setFirmware("");
      onDone();
      onClose();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not register.", "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Register device"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} isLoading={busy} disabled={identifier.trim().length < 3}>
            Register
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input label="Device identifier" value={identifier} onChange={(e) => setIdentifier(e.target.value)} hint="Label printed on the wearable, e.g. GCA-0002" autoCapitalize="characters" />
        <Input label="Firmware version (optional)" value={firmware} onChange={(e) => setFirmware(e.target.value)} />
      </div>
    </Modal>
  );
}

function AssignDeviceModal({ device, elders, onClose, onDone }: { device: AdminDeviceView; elders: AdminElderView[]; onClose: () => void; onDone: () => void }) {
  const [elderId, setElderId] = useState("");
  const [channelId, setChannelId] = useState("");
  const [readKey, setReadKey] = useState("");
  const [busy, setBusy] = useState(false);
  const { showToast } = useToast();
  const channelError = channelId && !/^\d+$/.test(channelId.trim()) ? "ThingSpeak channel IDs are numbers." : undefined;
  async function submit() {
    setBusy(true);
    try {
      await AdminApi.assignDevice(device.id, { elderId, channelId: channelId.trim(), readApiKey: readKey.trim() || undefined });
      showToast("Device assigned. Readings appear after the next successful poll.", "success");
      onDone();
      onClose();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not assign.", "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`Assign ${device.deviceIdentifier}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} isLoading={busy} disabled={!elderId || !channelId.trim() || Boolean(channelError)}>
            Assign
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Select
          label="Elder"
          value={elderId}
          onChange={(e) => setElderId(e.target.value)}
          options={[{ value: "", label: "Choose an elder" }, ...elders.map((e) => ({ value: e.elderId, label: `${e.name} (${e.email})` }))]}
        />
        <Input label="ThingSpeak channel ID" inputMode="numeric" value={channelId} onChange={(e) => setChannelId(e.target.value)} error={channelError} hint="The number on the channel page — not an API key." />
        <Input
          label="Read API key (private channels only)"
          type="password"
          autoComplete="off"
          value={readKey}
          onChange={(e) => setReadKey(e.target.value)}
          hint="Stored on the server, never shown again. Never enter the device WRITE key."
        />
      </div>
    </Modal>
  );
}
