"use client";

import { useState } from "react";
import Link from "next/link";
import { Cpu, Plus } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { useLiveDevice } from "@/hooks/useLiveDevice";
import { DeviceApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { AsyncView } from "@/components/ui/AsyncView";
import { DeviceStatusCard } from "@/components/domain/DeviceStatusCard";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Input } from "@/components/ui/Input";
import type { DeviceView } from "@/types/api";

/** docs/13 §24 Device Management. Current prototype: ESP8266 -> Wi-Fi -> ThingSpeak -> GCA Backend (no BLE pairing). */
export default function CaregiverDevicesPage() {
  const { data, isLoading, error, reload } = useFetch<DeviceView[]>(() => DeviceApi.list(), []);
  useLiveDevice(reload);
  const [isModalOpen, setIsModalOpen] = useState(false);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between">
        <h1 className="text-page-heading text-neutral-900">Devices</h1>
        <Button variant="primary" onClick={() => setIsModalOpen(true)}>
          <Plus className="h-4 w-4" strokeWidth={2.25} aria-hidden="true" />
          Register Device
        </Button>
      </div>

      <AsyncView
        data={data}
        isLoading={isLoading}
        error={error}
        onRetry={reload}
        isEmpty={(items) => items.length === 0}
        emptyTitle="No devices registered"
        emptyDescription="Register a wearable to begin monitoring."
        emptyIcon={Cpu} emptyIllustration="wristband"
      >
        {(devices) => (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {devices.map((device) => (
              <Link key={device.id} href={`/caregiver/devices/${device.id}`}>
                <DeviceStatusCard device={device} />
              </Link>
            ))}
          </div>
        )}
      </AsyncView>

      <RegisterDeviceModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} onCreated={reload} />
    </div>
  );
}

function RegisterDeviceModal({ isOpen, onClose, onCreated }: { isOpen: boolean; onClose: () => void; onCreated: () => void }) {
  const [deviceIdentifier, setDeviceIdentifier] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit() {
    setError(null);
    setIsSubmitting(true);
    try {
      await DeviceApi.register({ deviceIdentifier });
      onCreated();
      onClose();
      setDeviceIdentifier("");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not register this device.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Register Device"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleSubmit} isLoading={isSubmitting}>
            Register
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input
          label="Device ID"
          placeholder="e.g. GCA-DEV-0002"
          required
          value={deviceIdentifier}
          onChange={(e) => setDeviceIdentifier(e.target.value)}
        />
        {error && <p className="text-secondary text-emergency">{error}</p>}
      </div>
    </Modal>
  );
}
