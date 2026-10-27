"use client";

import { Bell, Cpu, Database, Server, TriangleAlert, Users, type LucideIcon } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { AdminApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { Card, CardHeader, Stat } from "@/components/ui/Card";
import { cn } from "@/lib/utils";
import type { SystemHealth } from "@/types/api";

/** docs/13 §30 Administrator Dashboard — platform/technical health only, never private elder health data. */
export default function AdminDashboardPage() {
  const { data, isLoading, error, reload } = useFetch<SystemHealth>(() => AdminApi.systemHealth(), []);

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-page-heading text-neutral-900">System Dashboard</h1>

      <AsyncView data={data} isLoading={isLoading} error={error} onRetry={reload}>
        {(health) => (
          <>
            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
              <StatusTile label="Backend" value={health.backend} icon={Server} />
              <StatusTile label="Database" value={health.database} icon={Database} />
              <StatusTile label="Notifications" value={health.notificationService} icon={Bell} />
              <StatusTile label="System Alerts" value={String(health.activeSystemAlertCount)} icon={TriangleAlert} isCount />
            </div>

            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
              <Card>
                <Users className="mb-2 h-4 w-4 text-neutral-400" strokeWidth={2} aria-hidden="true" />
                <Stat value={health.totalUsers} label="Total Users" size="sm" />
              </Card>
              <Card>
                <Cpu className="mb-2 h-4 w-4 text-neutral-400" strokeWidth={2} aria-hidden="true" />
                <Stat value={health.totalDevices} label="Total Devices" size="sm" />
              </Card>
            </div>

            <Card>
              <CardHeader title="Devices by Status" icon={Cpu} />
              <div className="flex flex-col divide-y divide-neutral-100">
                {health.devicesByStatus.map((row) => (
                  <div key={row.status} className="flex justify-between py-2 text-secondary text-neutral-700">
                    <span>{row.status}</span>
                    <span className="font-semibold text-neutral-900">{row._count}</span>
                  </div>
                ))}
              </div>
            </Card>
          </>
        )}
      </AsyncView>
    </div>
  );
}

function StatusTile({ label, value, icon: Icon, isCount }: { label: string; value: string; icon: LucideIcon; isCount?: boolean }) {
  const isHealthy = isCount ? value === "0" : value === "OK";
  return (
    <Card padding="compact">
      <div className="mb-2 flex items-center justify-between">
        <Icon className="h-4 w-4 text-neutral-400" strokeWidth={2} aria-hidden="true" />
        <span className={cn("h-2 w-2 rounded-pill", isHealthy ? "bg-success" : "bg-emergency")} aria-hidden="true" />
      </div>
      <p className={cn("text-stat-sm", isHealthy ? "text-neutral-900" : "text-emergency")}>{value}</p>
      <p className="text-caption text-neutral-500">{label}</p>
    </Card>
  );
}
