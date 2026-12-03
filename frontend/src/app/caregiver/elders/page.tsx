"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight, Mail, Phone, UserRoundPlus, UsersRound } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { ElderApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { AsyncView } from "@/components/ui/AsyncView";
import { Card } from "@/components/ui/Card";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/Toast";
import type { ElderSummary } from "@/types/api";

/** docs/13 §16 Caregiver Elder List. */
export default function CaregiverEldersPage() {
  const { data, isLoading, error, reload } = useFetch<ElderSummary[]>(() => ElderApi.list(), []);
  const [isModalOpen, setIsModalOpen] = useState(false);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between">
        <h1 className="text-page-heading text-neutral-900">Elders</h1>
        <Button variant="primary" onClick={() => setIsModalOpen(true)}>
          <UserRoundPlus className="h-4 w-4" strokeWidth={2.25} aria-hidden="true" />
          Add Elder
        </Button>
      </div>

      <AsyncView
        data={data}
        isLoading={isLoading}
        error={error}
        onRetry={reload}
        isEmpty={(items) => items.length === 0}
        emptyTitle="No elders yet"
        emptyDescription="Add an elder to begin monitoring."
        emptyIcon={UsersRound} emptyIllustration="home"
      >
        {(elders) => (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {elders.map((elder) => (
              <Link key={elder.id} href={`/caregiver/elders/${elder.id}`}>
                <Card className="flex items-center gap-3 transition-shadow hover:shadow-raised">
                  <Avatar name={elder.name} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-card-heading text-neutral-900">{elder.name}</p>
                    <p className="flex items-center gap-1.5 truncate text-secondary text-neutral-500">
                      <Mail className="h-3 w-3 shrink-0" strokeWidth={2} aria-hidden="true" />
                      {elder.email}
                    </p>
                    {elder.phone && (
                      <p className="flex items-center gap-1.5 text-secondary text-neutral-500">
                        <Phone className="h-3 w-3 shrink-0" strokeWidth={2} aria-hidden="true" />
                        {elder.phone}
                      </p>
                    )}
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-neutral-300" strokeWidth={2} aria-hidden="true" />
                </Card>
              </Link>
            ))}
          </div>
        )}
      </AsyncView>

      <AddElderModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} onCreated={reload} />
    </div>
  );
}

function AddElderModal({ isOpen, onClose, onCreated }: { isOpen: boolean; onClose: () => void; onCreated: () => void }) {
  const [form, setForm] = useState({ name: "", email: "", password: "", phone: "" });
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { showToast } = useToast();

  async function handleSubmit() {
    setError(null);
    setIsSubmitting(true);
    try {
      await ElderApi.createByCaregiver({ name: form.name, email: form.email, password: form.password, phone: form.phone || undefined });
      showToast("Elder added.", "success");
      onCreated();
      onClose();
      setForm({ name: "", email: "", password: "", phone: "" });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not add this elder.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Add Elder"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleSubmit} isLoading={isSubmitting}>
            Add Elder
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input label="Full Name" required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
        <Input label="Email" type="email" required value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
        <Input label="Phone (optional)" type="tel" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} />
        <Input
          label="Temporary Password"
          type="password"
          required
          hint="At least 8 characters. Share this with the elder securely."
          value={form.password}
          onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
        />
        {error && <p className="text-secondary text-emergency">{error}</p>}
      </div>
    </Modal>
  );
}
