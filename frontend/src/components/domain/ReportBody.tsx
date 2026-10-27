import { Activity, FileText, Pill, TriangleAlert, Wifi } from "lucide-react";
import { Card, CardHeader, Stat } from "../ui/Card";
import { ChartContainer } from "../ui/ChartContainer";
import { Table } from "../ui/Table";
import { Badge } from "../ui/Badge";
import { SEVERITY_META, DOSE_STATUS_META } from "@/lib/severity";
import { formatDateTime } from "@/lib/utils";
import type { Alert, AlertSeverity, MedicationDose, MedicationDoseStatus, ReportRecord } from "@/types/api";

export const REPORT_LABEL: Record<string, string> = {
  HEART_RATE_TREND: "Heart Rate Trend",
  SPO2_TREND: "SpO₂ Trend",
  FALL_EVENT_HISTORY: "Fall Event History",
  ALERT_HISTORY: "Alert History",
  MEDICATION_ADHERENCE: "Medication Adherence",
  DEVICE_CONNECTIVITY: "Device Connectivity",
};

function EmptyReport({ title, icon = FileText, message = "No data available for this period." }: { title: string; icon?: typeof FileText; message?: string }) {
  return (
    <Card>
      <CardHeader title={title} icon={icon} />
      <p className="text-secondary text-neutral-500">{message}</p>
    </Card>
  );
}

/** Renders one report record with a real, type-specific UI — never a raw JSON dump (docs/13 §26). */
export function ReportBody({ report }: { report: ReportRecord }) {
  const label = REPORT_LABEL[report.type] ?? report.type;

  if (report.type === "HEART_RATE_TREND" || report.type === "SPO2_TREND") {
    const points = (report.data.points as { timestamp: string; value: number | null }[] | undefined) ?? [];
    if (points.every((p) => p.value === null)) {
      return <EmptyReport title={label} icon={Activity} message="No readings were recorded in this period." />;
    }
    return (
      <div className="flex flex-col gap-2">
        <ChartContainer title={label} points={points} unit={report.type === "HEART_RATE_TREND" ? " BPM" : "%"} />
        {Boolean(report.data.includesSimulatedData) && (
          <p className="text-caption text-info">This period includes SIMULATED readings from development mode, not real sensor data.</p>
        )}
        <p className="text-caption text-neutral-500">Informational trend only — not a clinical assessment.</p>
      </div>
    );
  }

  if (report.type === "FALL_EVENT_HISTORY") {
    const events = (report.data.events as Alert[] | undefined) ?? [];
    if (events.length === 0) return <EmptyReport title={label} icon={TriangleAlert} message="No falls recorded in this period." />;
    return (
      <Card>
        <CardHeader title={label} icon={TriangleAlert} />
        <Stat value={events.length} label="Falls detected" />
        <div className="mt-4">
          <EventTable events={events} />
        </div>
      </Card>
    );
  }

  if (report.type === "ALERT_HISTORY") {
    const events = (report.data.events as Alert[] | undefined) ?? [];
    const bySeverity = (report.data.bySeverity as Record<string, number> | undefined) ?? {};
    if (events.length === 0) return <EmptyReport title={label} icon={FileText} message="No alerts in this period." />;
    return (
      <Card>
        <CardHeader title={label} icon={FileText} />
        <div className="flex flex-wrap gap-4">
          {Object.entries(bySeverity).map(([severity, count]) => {
            const meta = SEVERITY_META[severity as AlertSeverity];
            return <Stat key={severity} value={count} label={meta?.label ?? severity} size="sm" />;
          })}
        </div>
        <div className="mt-4">
          <EventTable events={events} />
        </div>
      </Card>
    );
  }

  if (report.type === "MEDICATION_ADHERENCE") {
    const doses = (report.data.doses as (MedicationDose & { medication?: { name: string } })[] | undefined) ?? [];
    const byStatus = (report.data.byStatus as Record<string, number> | undefined) ?? {};
    const total = (report.data.total as number | undefined) ?? doses.length;
    if (total === 0) return <EmptyReport title={label} icon={Pill} message="No scheduled doses in this period." />;

    const decided = (byStatus.TAKEN ?? 0) + (byStatus.DELAYED ?? 0) + (byStatus.MISSED ?? 0);
    const adherenceRate = decided > 0 ? Math.round((((byStatus.TAKEN ?? 0) + (byStatus.DELAYED ?? 0)) / decided) * 100) : null;

    return (
      <Card>
        <CardHeader title={label} icon={Pill} />
        <div className="flex flex-wrap gap-4">
          {adherenceRate !== null && <Stat value={`${adherenceRate}%`} label="Adherence rate" />}
          {(["TAKEN", "DELAYED", "MISSED", "UPCOMING", "DUE"] as MedicationDoseStatus[])
            .filter((s) => byStatus[s] !== undefined)
            .map((status) => (
              <Stat key={status} value={byStatus[status]} label={DOSE_STATUS_META[status].label} size="sm" />
            ))}
        </div>
        <div className="mt-4">
          <Table
            rowKey={(d) => d.id}
            rows={doses}
            columns={[
              { key: "medication", header: "Medication", render: (d) => d.medication?.name ?? "—" },
              { key: "scheduledFor", header: "Scheduled For", render: (d) => formatDateTime(d.scheduledFor) },
              {
                key: "status",
                header: "Status",
                render: (d) => {
                  const meta = DOSE_STATUS_META[d.status];
                  return <Badge icon={meta.icon} label={meta.label} className={meta.badgeClass} />;
                },
              },
            ]}
          />
        </div>
      </Card>
    );
  }

  if (report.type === "DEVICE_CONNECTIVITY") {
    const telemetryReadingCount = (report.data.telemetryReadingCount as number | undefined) ?? 0;
    const connectivityIssueCount = (report.data.connectivityIssueCount as number | undefined) ?? 0;
    if (telemetryReadingCount === 0 && connectivityIssueCount === 0) {
      return <EmptyReport title={label} icon={Wifi} message="No telemetry recorded in this period." />;
    }
    return (
      <Card>
        <CardHeader title={label} icon={Wifi} />
        <div className="flex flex-wrap gap-4">
          <Stat value={telemetryReadingCount} label="Telemetry readings" />
          <Stat value={connectivityIssueCount} label="Connectivity issues" />
        </div>
      </Card>
    );
  }

  return <EmptyReport title={label} icon={Activity} />;
}

function EventTable({ events }: { events: Alert[] }) {
  return (
    <Table
      rowKey={(a) => a.id}
      rows={events}
      columns={[
        { key: "detectedAt", header: "Detected", render: (a) => formatDateTime(a.detectedAt) },
        { key: "type", header: "Type", render: (a) => a.type.replace(/_/g, " ") },
        {
          key: "severity",
          header: "Severity",
          render: (a) => {
            const meta = SEVERITY_META[a.severity];
            return <Badge icon={meta.icon} label={meta.label} className={meta.badgeClass} />;
          },
        },
        { key: "status", header: "Status", render: (a) => a.status.replace(/_/g, " ") },
      ]}
    />
  );
}
