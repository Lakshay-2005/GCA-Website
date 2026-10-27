"use client";

import { Cpu } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { AdminApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { Table } from "@/components/ui/Table";
import { DeviceFreshnessBadge } from "@/components/ui/StatusIndicator";
import { timeAgo } from "@/lib/utils";
import type { AdminDeviceView } from "@/types/api";

/** docs/13 §32 Administrator Device Management — infrastructure status only. */
export default function AdminDevicesPage() {
  const { data, isLoading, error, reload } = useFetch<AdminDeviceView[]>(() => AdminApi.deviceInfrastructure(), []);

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-page-heading text-neutral-900">Device Infrastructure</h1>

      <AsyncView data={data} isLoading={isLoading} error={error} onRetry={reload} isEmpty={(items) => items.length === 0} emptyIcon={Cpu}>
        {(devices) => (
          <Table
            rowKey={(d) => d.id}
            rows={devices}
            columns={[
              { key: "deviceIdentifier", header: "Device ID", render: (d) => d.deviceIdentifier },
              { key: "status", header: "Status", render: (d) => d.status },
              { key: "freshness", header: "Freshness", render: (d) => <DeviceFreshnessBadge freshness={d.freshness} /> },
              { key: "telemetrySourceType", header: "Telemetry Source", render: (d) => d.telemetrySourceType ?? "Not configured" },
              { key: "lastTelemetryAt", header: "Last Telemetry", render: (d) => timeAgo(d.lastTelemetryAt) },
            ]}
          />
        )}
      </AsyncView>
    </div>
  );
}
