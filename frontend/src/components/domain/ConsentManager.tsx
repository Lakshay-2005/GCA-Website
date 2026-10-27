"use client";

import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { ElderApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { Card, CardHeader } from "@/components/ui/Card";
import { Toggle } from "@/components/ui/Toggle";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/utils";
import type { ConsentEntry, TrustedContactView } from "@/types/api";

/**
 * Only categories the backend actually enforces are offered. Emergency and
 * critical alerts are always shared with trusted contacts and are not
 * switchable here.
 */
const ENFORCED: { value: ConsentEntry["category"]; label: string; effect: string }[] = [
  { value: "HEART_RATE", label: "Heart rate and oxygen", effect: "Live readings, vitals trend reports and readings attached to alerts." },
  { value: "MEDICATION", label: "Medicine", effect: "Medicine list, dose history and adherence reports." },
];

export function ConsentManager({ elderId, large = false }: { elderId: string; large?: boolean }) {
  const contacts = useFetch<TrustedContactView[]>(() => ElderApi.listTrustedContacts(elderId), [elderId]);
  const policy = useFetch<ConsentEntry[]>(() => ElderApi.getAccessPolicy(elderId), [elderId]);
  const [busy, setBusy] = useState<string | null>(null);
  const { showToast } = useToast();

  async function toggle(contact: TrustedContactView, category: ConsentEntry["category"], current: boolean) {
    const key = `${contact.userId}:${category}`;
    setBusy(key);
    try {
      await ElderApi.updateAccessPolicy(elderId, contact.userId, [{ category, isGranted: !current }]);
      showToast(`${!current ? "Now sharing" : "Stopped sharing"} with ${contact.name}. This applies immediately.`, "success");
      policy.reload();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not update sharing.", "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardHeader title="What trusted contacts can see" icon={ShieldCheck} subtitle="Emergency and critical alerts are always shared." />
      {contacts.error ? (
        <p className="text-secondary text-emergency">{contacts.error}</p>
      ) : !contacts.data || !policy.data ? (
        <p className="text-secondary text-neutral-500">Loading…</p>
      ) : contacts.data.length === 0 ? (
        <p className={cn("text-neutral-600", large ? "text-body" : "text-secondary")}>No trusted contacts have been added yet.</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {contacts.data.map((c) => (
            <li key={c.id} className="rounded-md border border-neutral-200 p-3.5">
              <p className={cn("font-semibold text-neutral-900", large ? "text-elder-body" : "text-body")}>
                {c.name} <span className="font-normal text-neutral-600">({c.relationshipLabel})</span>
              </p>
              <div className="mt-2 flex flex-col divide-y divide-neutral-100">
                {ENFORCED.map((cat) => {
                  const granted = policy.data!.find((p) => p.granteeUserId === c.userId && p.category === cat.value)?.isGranted ?? false;
                  return (
                    <div key={cat.value} className="flex items-start justify-between gap-4 py-2.5">
                      <div>
                        <p className={cn("font-medium text-neutral-900", large ? "text-body" : "text-secondary")}>{cat.label}</p>
                        <p className="text-caption text-neutral-600">{cat.effect}</p>
                      </div>
                      <Toggle
                        label={`Share ${cat.label.toLowerCase()} with ${c.name}`}
                        checked={granted}
                        disabled={busy === `${c.userId}:${cat.value}`}
                        onChange={() => void toggle(c, cat.value, granted)}
                      />
                    </div>
                  );
                })}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
