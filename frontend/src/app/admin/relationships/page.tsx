"use client";

import { useMemo, useState } from "react";
import { Link2, Plus } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { AdminApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { AsyncView } from "@/components/ui/AsyncView";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { Checkbox } from "@/components/ui/Checkbox";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Badge } from "@/components/ui/Badge";
import { useToast } from "@/components/ui/Toast";
import type { AdminElderView, AdminRelationshipView, AdminUserView } from "@/types/api";

/**
 * Who cares for whom. Admins can link caregivers and deactivate any link, but
 * trusted contacts (and their consent) are managed by the elder or caregiver.
 * Only names and emails are shown — no clinical data.
 */
export default function AdminRelationshipsPage() {
  const rels = useFetch<AdminRelationshipView[]>(() => AdminApi.relationships(), []);
  const elders = useFetch<AdminElderView[]>(() => AdminApi.elders(), []);
  const caregivers = useFetch<AdminUserView[]>(() => AdminApi.listUsers({ role: "CAREGIVER", limit: 100 }), []);
  const [linkOpen, setLinkOpen] = useState(false);
  const [deactivate, setDeactivate] = useState<AdminRelationshipView | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const { showToast } = useToast();

  const byElder = useMemo(() => {
    const map = new Map<string, { name: string; items: AdminRelationshipView[] }>();
    for (const r of rels.data ?? []) {
      if (!showInactive && r.status === "INACTIVE") continue;
      const entry = map.get(r.elderId) ?? { name: r.elderName, items: [] };
      entry.items.push(r);
      map.set(r.elderId, entry);
    }
    return [...map.entries()];
  }, [rels.data, showInactive]);

  async function setStatus(r: AdminRelationshipView, status: "ACTIVE" | "INACTIVE") {
    try {
      await AdminApi.setRelationshipStatus(r.kind, r.id, status);
      showToast(status === "ACTIVE" ? "Relationship re-activated." : "Relationship deactivated. Access ends immediately.", "success");
      rels.reload();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not update.", "error");
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Relationships"
        description="Caregiver and trusted-contact links per elder. Deactivating a link removes that person's access immediately, including live updates."
        actions={
          <Button onClick={() => setLinkOpen(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Link caregiver
          </Button>
        }
      />
      <Checkbox label="Show inactive links" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />

      <AsyncView data={rels.data} isLoading={rels.isLoading} error={rels.error} onRetry={rels.reload} isEmpty={() => byElder.length === 0} emptyTitle="No relationships" emptyIcon={Link2}>
        {() => (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {byElder.map(([elderId, entry]) => (
              <Card key={elderId} padding="none">
                <h2 className="px-4 pb-2 pt-4 text-card-heading text-neutral-900">{entry.name}</h2>
                <ul className="divide-y divide-neutral-200/70">
                  {entry.items.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                      <div className="min-w-0">
                        <p className="text-body font-medium text-neutral-900">
                          {r.person.name} <span className="text-secondary font-normal text-neutral-600">· {r.person.email}</span>
                        </p>
                        <p className="text-secondary text-neutral-600">
                          {r.kind === "CAREGIVER" ? "Caregiver" : "Trusted contact"} · {r.detail}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {r.status === "INACTIVE" && <Badge label="Inactive" className="bg-neutral-100 text-neutral-700" />}
                        {r.status === "ACTIVE" ? (
                          <Button variant="destructive" size="sm" onClick={() => setDeactivate(r)}>
                            Deactivate
                          </Button>
                        ) : r.kind === "CAREGIVER" ? (
                          <Button variant="secondary" size="sm" onClick={() => void setStatus(r, "ACTIVE")}>
                            Re-activate
                          </Button>
                        ) : (
                          <span className="text-caption text-neutral-600">Re-add via the elder&apos;s caregiver</span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
          </div>
        )}
      </AsyncView>

      {linkOpen && (
        <LinkCaregiverModal
          elders={elders.data ?? []}
          caregivers={(caregivers.data ?? []).filter((c) => c.status === "ACTIVE")}
          onClose={() => setLinkOpen(false)}
          onDone={rels.reload}
        />
      )}
      <ConfirmDialog
        isOpen={Boolean(deactivate)}
        onClose={() => setDeactivate(null)}
        onConfirm={async () => {
          if (deactivate) await setStatus(deactivate, "INACTIVE");
          setDeactivate(null);
        }}
        title="Deactivate relationship?"
        description={`${deactivate?.person.name ?? ""} will immediately lose access to ${deactivate?.elderName ?? "this elder"}, including alerts.`}
        confirmLabel="Deactivate"
        tone="destructive"
      />
    </div>
  );
}

function LinkCaregiverModal({
  elders,
  caregivers,
  onClose,
  onDone,
}: {
  elders: AdminElderView[];
  caregivers: AdminUserView[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [elderId, setElderId] = useState("");
  const [caregiverUserId, setCaregiverUserId] = useState("");
  const [isPrimary, setIsPrimary] = useState(false);
  const [busy, setBusy] = useState(false);
  const { showToast } = useToast();
  async function submit() {
    setBusy(true);
    try {
      await AdminApi.linkCaregiver({ elderId, caregiverUserId, isPrimary });
      showToast("Caregiver linked. They can now see and act on this elder's alerts.", "success");
      onDone();
      onClose();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not link.", "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Link a caregiver to an elder"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} isLoading={busy} disabled={!elderId || !caregiverUserId}>
            Link
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Select label="Elder" value={elderId} onChange={(e) => setElderId(e.target.value)} options={[{ value: "", label: "Choose an elder" }, ...elders.map((e) => ({ value: e.elderId, label: e.name }))]} />
        <Select
          label="Caregiver"
          value={caregiverUserId}
          onChange={(e) => setCaregiverUserId(e.target.value)}
          options={[{ value: "", label: "Choose a caregiver" }, ...caregivers.map((c) => ({ value: c.id, label: `${c.name} (${c.email})` }))]}
        />
        <Checkbox label="Primary caregiver" checked={isPrimary} onChange={(e) => setIsPrimary(e.target.checked)} />
      </div>
    </Modal>
  );
}
