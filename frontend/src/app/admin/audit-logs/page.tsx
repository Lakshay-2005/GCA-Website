"use client";

import { useState } from "react";
import { CheckCircle2, Fingerprint, XCircle } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { AdminApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { Table } from "@/components/ui/Table";
import { Badge } from "@/components/ui/Badge";
import { Pagination } from "@/components/ui/Pagination";
import { formatDateTime } from "@/lib/utils";
import type { AuditLogEntry, PaginationMeta } from "@/types/api";

/** docs/13 §33 Administrator Audit Logs — actor, action, resource, timestamp, result. */
export default function AdminAuditLogsPage() {
  const [page, setPage] = useState(1);
  const limit = 25;
  const { data, isLoading, error, reload } = useFetch<{ items: AuditLogEntry[]; meta: PaginationMeta }>(
    async () => {
      const res = await AdminApi.auditLogs({ page, limit });
      return { data: { items: res.data, meta: res.meta as PaginationMeta } };
    },
    [page],
  );

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-page-heading text-neutral-900">Audit Logs</h1>

      <AsyncView data={data} isLoading={isLoading} error={error} onRetry={reload} isEmpty={(d) => d.items.length === 0} emptyIcon={Fingerprint}>
        {(result) => (
          <>
            <Table
              rowKey={(entry) => entry.id}
              rows={result.items}
              columns={[
                { key: "createdAt", header: "Time", render: (e) => formatDateTime(e.createdAt) },
                { key: "actor", header: "Actor", render: (e) => e.actor?.name ?? "System" },
                { key: "action", header: "Action", render: (e) => e.action },
                { key: "resourceType", header: "Resource", render: (e) => e.resourceType },
                {
                  key: "result",
                  header: "Result",
                  render: (e) => (
                    <Badge
                      icon={e.result === "SUCCESS" ? CheckCircle2 : XCircle}
                      label={e.result}
                      className={e.result === "SUCCESS" ? "bg-success-light text-success" : "bg-emergency-light text-emergency"}
                    />
                  ),
                },
              ]}
            />
            {result.meta && <Pagination meta={result.meta} onPageChange={setPage} />}
          </>
        )}
      </AsyncView>
    </div>
  );
}
