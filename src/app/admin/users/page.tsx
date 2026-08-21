"use client";

import { Ban, CheckCircle2, UsersRound } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { AdminApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { Table } from "@/components/ui/Table";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { formatDateTime } from "@/lib/utils";
import type { AdminUserView } from "@/types/api";

/** docs/13 §31 Administrator User Management. */
export default function AdminUsersPage() {
  const { data, isLoading, error, reload } = useFetch<AdminUserView[]>(() => AdminApi.listUsers({ page: 1, limit: 100 }), []);
  const { showToast } = useToast();

  async function toggleStatus(user: AdminUserView) {
    const nextStatus = user.status === "ACTIVE" ? "DISABLED" : "ACTIVE";
    try {
      await AdminApi.setUserStatus(user.id, nextStatus);
      showToast(`Account ${nextStatus === "ACTIVE" ? "enabled" : "disabled"}.`, "success");
      reload();
    } catch {
      showToast("Could not update this account.", "error");
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-page-heading text-neutral-900">Users</h1>

      <AsyncView data={data} isLoading={isLoading} error={error} onRetry={reload} isEmpty={(items) => items.length === 0} emptyIcon={UsersRound}>
        {(users) => (
          <Table
            rowKey={(u) => u.id}
            rows={users}
            columns={[
              { key: "name", header: "Name", render: (u) => u.name },
              { key: "email", header: "Email", render: (u) => u.email },
              { key: "role", header: "Role", render: (u) => u.role.replace(/_/g, " ") },
              {
                key: "status",
                header: "Status",
                render: (u) => (
                  <Badge
                    icon={u.status === "ACTIVE" ? CheckCircle2 : Ban}
                    label={u.status}
                    className={u.status === "ACTIVE" ? "bg-success-light text-success" : "bg-neutral-200 text-neutral-600"}
                  />
                ),
              },
              { key: "createdAt", header: "Joined", render: (u) => formatDateTime(u.createdAt) },
              {
                key: "actions",
                header: "",
                render: (u) =>
                  u.role === "ADMIN" ? null : (
                    <Button variant={u.status === "ACTIVE" ? "destructive" : "secondary"} size="sm" onClick={() => toggleStatus(u)}>
                      {u.status === "ACTIVE" ? "Disable" : "Enable"}
                    </Button>
                  ),
              },
            ]}
          />
        )}
      </AsyncView>
    </div>
  );
}
