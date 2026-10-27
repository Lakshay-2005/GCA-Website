"use client";

import { useState } from "react";
import { LogOut, UserRound } from "lucide-react";
import { useAuth } from "@/lib/auth/AuthContext";
import { AuthApi } from "@/lib/api/endpoints";
import { useToast } from "@/components/ui/Toast";
import { Card, CardHeader } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Button } from "@/components/ui/Button";
import { Avatar } from "@/components/ui/Avatar";
import { ConsentManager } from "@/components/domain/ConsentManager";
import { useOwnElderId } from "@/hooks/useOwnElderId";

/** docs/11 §5.1 Profile / Settings — elder-friendly: large text, large touch targets, minimal fields. */
export default function ElderProfilePage() {
  const { user, logout, refreshUser } = useAuth();
  const { showToast } = useToast();
  const [name, setName] = useState(user?.name ?? "");
  const [language, setLanguage] = useState<"EN" | "HI">(user?.preferredLanguage ?? "EN");
  const [isSaving, setIsSaving] = useState(false);
  const { elderId } = useOwnElderId();

  if (!user) return null;

  async function handleSave() {
    setIsSaving(true);
    try {
      await AuthApi.updateMe({ name, preferredLanguage: language });
      await refreshUser();
      showToast("Saved.", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not save changes.", "error");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-5">
      <h1 className="text-elder-heading text-neutral-900">My profile & sharing</h1>

      <Card className="flex items-center gap-4">
        <Avatar name={user.name} size="lg" />
        <p className="text-elder-body font-semibold text-neutral-900">{user.name}</p>
      </Card>

      <Card>
        <CardHeader title="My Details" icon={UserRound} />
        <div className="flex flex-col gap-4">
          <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} />
          <Input label="Email" value={user.email} disabled />
          <Select
            label="Voice assistant language"
            value={language}
            onChange={(e) => setLanguage(e.target.value as "EN" | "HI")}
            options={[
              { value: "EN", label: "English" },
              { value: "HI", label: "Hindi" },
            ]}
          />
          <Button variant="primary" size="elder" fullWidth onClick={handleSave} isLoading={isSaving}>
            Save
          </Button>
        </div>
      </Card>

      {elderId && <ConsentManager elderId={elderId} large />}

      <Button variant="destructive" size="elder" fullWidth onClick={() => void logout()}>
        <LogOut className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
        Log Out
      </Button>
    </div>
  );
}
