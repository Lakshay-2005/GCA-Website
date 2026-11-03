"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { NotificationApi } from "@/lib/api/endpoints";
import { useFetch } from "@/hooks/useFetch";
import { useRealtimeEvent } from "@/hooks/useRealtimeEvent";
import { AsyncView } from "@/components/ui/AsyncView";
import { NotificationItem } from "./NotificationItem";
import { Button } from "@/components/ui/Button";
import type { AppNotification } from "@/types/api";

/**
 * In-app notification center (docs/13 §35, docs/14 §22).
 * Reading a notification is distinct from acknowledging its underlying alert.
 */
/** `alertPath` is where a click on an alert notification goes; ":id" is replaced by the alert id. Omit it for roles without an alert page. */
export function NotificationCenter({ alertPath }: { alertPath?: string }) {
  const router = useRouter();
  const [page, setPage] = useState(1);
  const { data, isLoading, error, reload } = useFetch<AppNotification[]>(() => NotificationApi.list({ page, limit: 20 }), [page]);

  useRealtimeEvent("notification.created", useCallback(() => reload(), [reload]));

  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  const [allRead, setAllRead] = useState(false);

  // Optimistic: navigate / mark read immediately, sync with the server in the background.
  function handleClick(notification: AppNotification) {
    if (!notification.isRead) {
      setReadIds((prev) => new Set(prev).add(notification.id));
      NotificationApi.markRead(notification.id).catch(() => undefined);
    }
    if (notification.alertId && alertPath) router.push(alertPath.replace(":id", notification.alertId));
  }

  async function markAllRead() {
    setAllRead(true);
    try {
      await NotificationApi.markAllRead();
    } catch {
      setAllRead(false);
    }
    reload();
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h1 className="text-page-heading text-neutral-900">Notifications</h1>
        <Button variant="secondary" size="sm" onClick={markAllRead}>
          Mark All Read
        </Button>
      </div>

      <AsyncView
        data={data}
        isLoading={isLoading}
        error={error}
        onRetry={reload}
        isEmpty={(items) => items.length === 0}
        emptyTitle="No notifications yet"
        emptyDescription="You'll see medication reminders, alerts, and messages here."
      >
        {(items) => (
          <div className="flex flex-col gap-2">
            {items.map((n) => (
              <NotificationItem
                key={n.id}
                notification={allRead || readIds.has(n.id) ? { ...n, isRead: true } : n}
                onClick={() => handleClick(n)}
              />
            ))}
          </div>
        )}
      </AsyncView>
    </div>
  );
}
