"use client";

import { useState } from "react";
import { LogOut, Palette, ShieldCheck, UserRound } from "lucide-react";
import { useAuth } from "@/lib/auth/AuthContext";
import { AuthApi } from "@/lib/api/endpoints";
import { useToast } from "@/components/ui/Toast";
import { Card, CardHeader } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { Avatar } from "@/components/ui/Avatar";
import { ThemeToggle } from "@/components/layout/ThemeToggle";

const ROLE_LABEL: Record<string, string> = {
  ELDER: "Elder",
  CAREGIVER: "Caregiver",
  TRUSTED_CONTACT: "Trusted Contact",
  ADMIN: "Administrator",
};

/** Shared account profile/settings screen for Caregiver, Trusted Contact, and Administrator roles. */
export function ProfileSettings() {
  const { user, logout, refreshUser } = useAuth();
  const { showToast } = useToast();
  const [name, setName] = useState(user?.name ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [isSaving, setIsSaving] = useState(false);

  if (!user) return null;

  async function handleSave() {
    setIsSaving(true);
    try {
      await AuthApi.updateMe({ name, phone });
      await refreshUser();
      showToast("Changes saved.", "success");
    } catch {
      showToast("Could not save changes.", "error");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="flex max-w-xl flex-col gap-5">
      <h1 className="text-page-heading text-neutral-900">Profile</h1>

      <Card className="flex items-center gap-4">
        <Avatar name={user.name} size="lg" />
        <div>
          <p className="text-card-heading text-neutral-900">{user.name}</p>
          <p className="mt-0.5 flex items-center gap-1.5 text-secondary text-neutral-500">
            <ShieldCheck className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
            {ROLE_LABEL[user.role] ?? user.role}
          </p>
        </div>
      </Card>

      <Card>
        <CardHeader title="Appearance" icon={Palette} subtitle="Light, dark, or follow this device" />
        <ThemeToggle showLabels layoutId="theme-thumb-profile" className="max-w-sm" />
      </Card>

      <Card>
        <CardHeader title="Account details" icon={UserRound} />
        <div className="flex flex-col gap-4">
          <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} />
          <Input label="Email" value={user.email} disabled />
          <Input label="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <Button variant="primary" onClick={handleSave} isLoading={isSaving} className="self-start">
            Save Changes
          </Button>
        </div>
      </Card>

      <Card padding="none">
        <button
          onClick={() => void logout()}
          className="flex min-h-touch w-full items-center gap-3 rounded-card px-5 py-3.5 text-body font-medium text-emergency transition-colors hover:bg-emergency-light/60"
        >
          <LogOut className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
          Log Out
        </button>
      </Card>
    </div>
  );
}
