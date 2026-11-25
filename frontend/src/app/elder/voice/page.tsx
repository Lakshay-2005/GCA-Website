"use client";
import { useState } from "react";
import { SagePanel } from "@/components/domain/SagePanel";
import { ApiClientError } from "@/lib/api/client";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { formatDateTime } from "@/lib/utils";
import { useOwnElderId } from "@/hooks/useOwnElderId";
import { useFetch } from "@/hooks/useFetch";
import { ReminderApi } from "@/lib/api/endpoints";
import { useToast } from "@/components/ui/Toast";
import type { Reminder } from "@/types/api";

export default function ElderVoicePage() {
  const { elderId } = useOwnElderId();
  const [refreshKey, setRefreshKey] = useState(0);
  return <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
    <SagePanel onChanged={() => setRefreshKey(k => k + 1)} />
    {elderId && <RemindersCard elderId={elderId} refreshKey={refreshKey} />}
  </div>;
}

/**
 * Typed reminder form + list. Reminders are saved by the backend and delivered
 * as in-app notifications when due; the list shows what is actually stored.
 */
function RemindersCard({ elderId, refreshKey }: { elderId: string; refreshKey: number }) {
  const { data, reload } = useFetch<Reminder[]>(() => ReminderApi.list(elderId), [elderId, refreshKey]);
  const [text, setText] = useState("");
  const [when, setWhen] = useState("");
  const [saving, setSaving] = useState(false);
  const { showToast } = useToast();

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || !when) return;
    setSaving(true);
    try {
      await ReminderApi.create(elderId, { text: text.trim(), dueAt: new Date(when).toISOString() });
      setText("");
      setWhen("");
      showToast("Reminder saved.", "success");
      reload();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not save the reminder.", "error");
    } finally {
      setSaving(false);
    }
  }

  async function cancel(id: string) {
    try {
      await ReminderApi.cancel(id);
      reload();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not cancel.", "error");
    }
  }

  const pending = (data ?? []).filter((r) => r.status === "PENDING");

  return (
    <Card className="w-full text-left">
      <h2 className="text-card-heading text-neutral-900">My reminders</h2>
      <form onSubmit={save} className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto_auto] sm:items-end">
        <Input label="Remind me to" value={text} onChange={(e) => setText(e.target.value)} maxLength={200} />
        <Input label="When" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
        <Button type="submit" isLoading={saving} disabled={!text.trim() || !when}>
          Save
        </Button>
      </form>
      {pending.length === 0 ? (
        <p className="mt-3 text-secondary text-neutral-500">No upcoming reminders.</p>
      ) : (
        <ul className="mt-3 divide-y divide-neutral-100">
          {pending.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 py-2">
              <div>
                <p className="text-body text-neutral-900">{r.text}</p>
                <p className="text-caption text-neutral-500">
                  {formatDateTime(r.dueAt)}
                  {r.source === "VOICE" && " · created by voice"}
                </p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => void cancel(r.id)} aria-label={`Cancel reminder: ${r.text}`}>
                Cancel
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
