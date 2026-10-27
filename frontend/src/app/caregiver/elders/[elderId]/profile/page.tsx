"use client";

import { useState } from "react";
import { ApiClientError } from "@/lib/api/client";
import { UserPlus, UserRound, UsersRound } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { ElderApi } from "@/lib/api/endpoints";
import { AsyncView } from "@/components/ui/AsyncView";
import { Card, CardHeader } from "@/components/ui/Card";
import { Avatar } from "@/components/ui/Avatar";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { Button } from "@/components/ui/Button";
import { Toggle } from "@/components/ui/Toggle";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import type { ConsentEntry, ElderSummary, TrustedContactView } from "@/types/api";

const CONSENT_CATEGORIES: { value: ConsentEntry["category"]; label: string }[] = [
  { value: "WEEKLY_REPORT", label: "Weekly Report" },
  { value: "MEDICATION", label: "Medication" },
  { value: "DAILY_WELLNESS", label: "Daily Wellness" },
  { value: "HEART_RATE", label: "Heart Rate" },
  { value: "MEDICAL_HISTORY", label: "Medical History" },
  { value: "CLINICAL_REPORTS", label: "Clinical Reports" },
];

/** docs/13 §23 Caregiver Elder Profile — personal info, medical history, emergency contacts, privacy/consent. */
export default function CaregiverElderProfilePage({ params }: { params: { elderId: string } }) {
  const { elderId } = params;
  const { data: elder, isLoading, error, reload } = useFetch<ElderSummary>(() => ElderApi.get(elderId), [elderId]);
  const { data: contacts, reload: reloadContacts } = useFetch<TrustedContactView[]>(() => ElderApi.listTrustedContacts(elderId), [elderId]);

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-page-heading text-neutral-900">Elder Profile</h1>

      <AsyncView data={elder} isLoading={isLoading} error={error} onRetry={reload}>
        {(elderData) => <PersonalInfoCard elderId={elderId} elder={elderData} onSaved={reload} />}
      </AsyncView>

      <Card>
        <CardHeader title="Emergency Contacts" icon={UsersRound} action={<AddContactButton elderId={elderId} onAdded={reloadContacts} />} />
        <div className="flex flex-col gap-3">
          {contacts && contacts.length === 0 && <p className="text-body text-neutral-600">No trusted contacts added yet.</p>}
          {contacts?.map((contact) => (
            <ContactRow key={contact.id} elderId={elderId} contact={contact} onChanged={reloadContacts} />
          ))}
        </div>
      </Card>
    </div>
  );
}

function PersonalInfoCard({ elderId, elder, onSaved }: { elderId: string; elder: ElderSummary; onSaved: () => void }) {
  const [address, setAddress] = useState(elder.address ?? "");
  const [timezone, setTimezone] = useState(elder.timezone ?? "Asia/Kolkata");
  const [medicalHistory, setMedicalHistory] = useState(elder.medicalHistory ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const { showToast } = useToast();

  async function handleSave() {
    setIsSaving(true);
    try {
      await ElderApi.update(elderId, { address, medicalHistory, timezone: timezone.trim() });
      showToast("Saved.", "success");
      onSaved();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not save changes.", "error");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader title="Personal & Medical Information" icon={UserRound} />
      <div className="flex flex-col gap-4">
        <Input label="Name" value={elder.name} disabled />
        <Input label="Email" value={elder.email} disabled />
        <Input label="Address" value={address} onChange={(e) => setAddress(e.target.value)} />
        <Input
          label="Timezone (IANA)"
          value={timezone}
          onChange={(e) => setTimezone(e.target.value)}
          hint="Medication times are interpreted in this timezone, e.g. Asia/Kolkata."
        />
        <Textarea label="Medical History" value={medicalHistory} onChange={(e) => setMedicalHistory(e.target.value)} rows={4} />
        <Button variant="primary" onClick={handleSave} isLoading={isSaving} className="self-start">
          Save
        </Button>
      </div>
    </Card>
  );
}

function ContactRow({ elderId, contact, onChanged }: { elderId: string; contact: TrustedContactView; onChanged: () => void }) {
  const { data: policy, reload: reloadPolicy } = useFetch<ConsentEntry[]>(() => ElderApi.getAccessPolicy(elderId), [elderId]);
  const { showToast } = useToast();

  const contactConsents = policy?.filter((p) => p.granteeUserId === contact.userId) ?? [];

  async function toggleCategory(category: ConsentEntry["category"], current: boolean) {
    try {
      await ElderApi.updateAccessPolicy(elderId, contact.userId, [{ category, isGranted: !current }]);
      reloadPolicy();
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not update access.", "error");
    }
  }

  async function handleRemove() {
    try {
      await ElderApi.removeTrustedContact(contact.id);
      showToast("Contact removed.", "success");
      onChanged();
    } catch {
      showToast("Could not remove contact.", "error");
    }
  }

  return (
    <div className="rounded-card border border-neutral-200 p-3.5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Avatar name={contact.name} size="sm" />
          <div>
            <p className="text-body font-medium text-neutral-900">
              {contact.name} <span className="text-secondary font-normal text-neutral-500">({contact.relationshipLabel})</span>
            </p>
            <p className="text-secondary text-neutral-500">{contact.email}</p>
          </div>
        </div>
        <Button variant="destructive" size="sm" onClick={handleRemove}>
          Remove
        </Button>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 border-t border-neutral-100 pt-3 sm:grid-cols-3">
        {CONSENT_CATEGORIES.map((cat) => {
          const entry = contactConsents.find((c) => c.category === cat.value);
          const isGranted = entry?.isGranted ?? false;
          return (
            <div key={cat.value} className="flex items-center justify-between gap-2 text-secondary text-neutral-700">
              {cat.label}
              <Toggle label={`Share ${cat.label} with ${contact.name}`} checked={isGranted} onChange={() => toggleCategory(cat.value, isGranted)} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

function AddContactButton({ elderId, onAdded }: { elderId: string; onAdded: () => void }) {
  const [isOpen, setIsOpen] = useState(false);
  const [form, setForm] = useState({ email: "", relationshipLabel: "" });
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit() {
    setError(null);
    setIsSubmitting(true);
    try {
      await ElderApi.addTrustedContact(elderId, form);
      onAdded();
      setIsOpen(false);
      setForm({ email: "", relationshipLabel: "" });
    } catch {
      setError("Could not add this contact. Make sure they have a Trusted Contact account.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setIsOpen(true)}>
        <UserPlus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
        Add Contact
      </Button>
      <Modal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title="Add Trusted Contact"
        footer={
          <>
            <Button variant="secondary" onClick={() => setIsOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleSubmit} isLoading={isSubmitting}>
              Add
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Input label="Email" type="email" required value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
          <Input
            label="Relationship"
            placeholder="e.g. Daughter"
            required
            value={form.relationshipLabel}
            onChange={(e) => setForm((f) => ({ ...f, relationshipLabel: e.target.value }))}
          />
          {error && <p className="text-secondary text-emergency">{error}</p>}
        </div>
      </Modal>
    </>
  );
}
