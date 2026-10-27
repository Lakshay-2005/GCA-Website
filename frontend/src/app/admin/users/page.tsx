"use client";

import { useState } from "react";
import { Ban, CheckCircle2, Pencil, Plus, Trash2, UserX, UsersRound } from "lucide-react";
import { useFetch } from "@/hooks/useFetch";
import { AdminApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { AsyncView } from "@/components/ui/AsyncView";
import { Table } from "@/components/ui/Table";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";
import { formatDateTime } from "@/lib/utils";
import type { AdminUserView } from "@/types/api";

const STATUS_STYLE: Record<string, string> = {
  ACTIVE: "bg-success-light text-success",
  DISABLED: "bg-neutral-200 text-neutral-600",
  DELETED: "bg-emergency-light text-emergency",
};

/** docs/13 §31 Administrator User Management — full create/view/edit/enable/disable/delete workflow. */
export default function AdminUsersPage() {
  const { data, isLoading, error, reload } = useFetch<AdminUserView[]>(() => AdminApi.listUsers({ page: 1, limit: 100 }), []);
  const { showToast } = useToast();

  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<AdminUserView | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminUserView | null>(null);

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
      <div className="flex items-center justify-between">
        <h1 className="text-page-heading text-neutral-900">Users</h1>
        <Button variant="primary" onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" strokeWidth={2.25} aria-hidden="true" />
          Add User
        </Button>
      </div>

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
                    icon={u.status === "ACTIVE" ? CheckCircle2 : u.status === "DELETED" ? UserX : Ban}
                    label={u.status}
                    className={STATUS_STYLE[u.status] ?? STATUS_STYLE.DISABLED}
                  />
                ),
              },
              { key: "createdAt", header: "Joined", render: (u) => formatDateTime(u.createdAt) },
              {
                key: "actions",
                header: "",
                render: (u) =>
                  u.role === "ADMIN" || u.status === "DELETED" ? null : (
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <Button variant="secondary" size="sm" onClick={() => setEditTarget(u)}>
                        <Pencil className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                        Edit
                      </Button>
                      <Button variant={u.status === "ACTIVE" ? "destructive" : "secondary"} size="sm" onClick={() => toggleStatus(u)}>
                        {u.status === "ACTIVE" ? "Disable" : "Enable"}
                      </Button>
                      <Button variant="emergency" size="sm" onClick={() => setDeleteTarget(u)}>
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                        Delete
                      </Button>
                    </div>
                  ),
              },
            ]}
          />
        )}
      </AsyncView>

      <CreateUserModal isOpen={createOpen} onClose={() => setCreateOpen(false)} onCreated={reload} />
      {editTarget && <EditUserModal user={editTarget} onClose={() => setEditTarget(null)} onSaved={reload} />}
      {deleteTarget && (
        <ConfirmDialog
          isOpen={Boolean(deleteTarget)}
          onClose={() => setDeleteTarget(null)}
          title={`Delete ${deleteTarget.name}?`}
          confirmLabel="Delete Account"
          requireTypedConfirmation="DELETE"
          description={
            <div className="flex flex-col gap-2">
              <p>This permanently removes this person&apos;s ability to sign in and anonymizes their name, email, and phone number.</p>
              <ul className="list-disc pl-4">
                <li>Their care relationships (elder assignments, trusted-contact access) are deactivated, not deleted.</li>
                <li>Health, alert, and audit records they are linked to are preserved for the audit trail — they are not erased.</li>
                <li>This action cannot be undone from the UI.</li>
              </ul>
            </div>
          }
          onConfirm={async () => {
            try {
              await AdminApi.deleteUser(deleteTarget.id);
              showToast("Account deleted.", "success");
              reload();
            } catch (err) {
              showToast(err instanceof ApiClientError ? err.message : "Could not delete this account.", "error");
              throw err;
            }
          }}
        />
      )}
    </div>
  );
}

function CreateUserModal({ isOpen, onClose, onCreated }: { isOpen: boolean; onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"CAREGIVER" | "TRUSTED_CONTACT" | "ADMIN">("CAREGIVER");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function reset() {
    setName("");
    setEmail("");
    setPhone("");
    setPassword("");
    setRole("CAREGIVER");
    setError(null);
  }

  async function handleSubmit() {
    setError(null);
    setIsSubmitting(true);
    try {
      await AdminApi.createUser({ name, email, password, role, phone: phone || undefined });
      onCreated();
      onClose();
      reset();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not create this account.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        onClose();
        reset();
      }}
      title="Add User"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleSubmit} isLoading={isSubmitting}>
            Create Account
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Select
          label="Role"
          value={role}
          onChange={(e) => setRole(e.target.value as typeof role)}
          options={[
            { value: "CAREGIVER", label: "Caregiver" },
            { value: "TRUSTED_CONTACT", label: "Trusted Contact" },
            { value: "ADMIN", label: "Administrator" },
          ]}
        />
        <Input label="Full name" required value={name} onChange={(e) => setName(e.target.value)} />
        <Input label="Email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Input label="Phone (optional)" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <Input
          label="Temporary password"
          type="password"
          required
          minLength={8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          hint="At least 8 characters. Share this with the user securely — they should change it after first login."
        />
        {error && <p className="text-secondary text-emergency">{error}</p>}
      </div>
    </Modal>
  );
}

function EditUserModal({ user, onClose, onSaved }: { user: AdminUserView; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [phone, setPhone] = useState(user.phone ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit() {
    setError(null);
    setIsSubmitting(true);
    try {
      await AdminApi.updateUser(user.id, { name, email, phone: phone || undefined });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not save these changes.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`Edit ${user.name}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleSubmit} isLoading={isSubmitting}>
            Save Changes
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input label="Full name" required value={name} onChange={(e) => setName(e.target.value)} />
        <Input label="Email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Input label="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
        {error && <p className="text-secondary text-emergency">{error}</p>}
      </div>
    </Modal>
  );
}
