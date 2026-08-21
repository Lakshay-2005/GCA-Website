import { Watch, Wifi } from "lucide-react";
import { Card, CardHeader } from "../ui/Card";
import { DeviceFreshnessBadge } from "../ui/StatusIndicator";
import { timeAgo } from "@/lib/utils";
import type { DeviceView } from "@/types/api";

/** Battery percentage is intentionally omitted — not part of current hardware telemetry (docs/12 §12). */
export function DeviceStatusCard({ device }: { device: DeviceView }) {
  return (
    <Card>
      <CardHeader title={device.deviceIdentifier} icon={Watch} action={<DeviceFreshnessBadge freshness={device.freshness} />} />
      <div className="flex flex-col gap-2 text-secondary text-neutral-600">
        <p className="flex items-center gap-1.5">
          <Wifi className="h-3.5 w-3.5 text-neutral-400" strokeWidth={2} aria-hidden="true" />
          {device.lastWifiRssi !== null ? `${device.lastWifiRssi} dBm` : "No signal data"}
        </p>
        <p>Status: <span className="font-medium text-neutral-700">{device.status}</span></p>
      </div>
      <p className="mt-2 text-caption text-neutral-400">Last telemetry: {timeAgo(device.lastTelemetryAt)}</p>
    </Card>
  );
}
