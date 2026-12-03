"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Mail, Phone, User } from "lucide-react";
import { useAuth, ROLE_HOME } from "@/lib/auth/AuthContext";
import { ApiClientError } from "@/lib/api/client";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Button } from "@/components/ui/Button";
import { LogoMark } from "@/components/brand/Logo";
import { BlushRibbons } from "@/components/brand/Illustration";

/**
 * docs/13 §6 Registration. Role selection is limited to non-privileged roles —
 * Platform Administrator accounts can never be self-registered (docs/13 §6, docs/17 §5).
 */
export default function RegisterPage() {
  const { register } = useAuth();
  const router = useRouter();
  const [form, setForm] = useState({ name: "", email: "", password: "", confirmPassword: "", role: "ELDER" as const, phone: "" });
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (form.password !== form.confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    if (form.password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }

    setIsSubmitting(true);
    try {
      const user = await register({ name: form.name, email: form.email, password: form.password, role: form.role, phone: form.phone || undefined });
      router.push(ROLE_HOME[user.role]);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Unable to reach the server. Please check your connection.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-neutral-50 px-4 py-8">
      <BlushRibbons className="absolute -right-24 -top-10 h-56 w-[620px] rotate-180" />
      <BlushRibbons className="absolute -bottom-12 -left-24 h-52 w-[620px]" />
      <div className="relative w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <LogoMark className="mb-3 h-11 w-11" />
          <p className="text-page-heading text-neutral-900">Create your account</p>
          <p className="text-secondary text-neutral-500">Join Geriatric Care Assistant</p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4 rounded-container border border-neutral-200 bg-surface p-6 shadow-raised">
          <Input label="Full Name" icon={User} required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
          <Input label="Email" type="email" icon={Mail} autoComplete="email" required value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
          <Input label="Phone (optional)" type="tel" icon={Phone} value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} />
          <Select
            label="I am a..."
            value={form.role}
            onChange={(e) => setForm((f) => ({ ...f, role: e.target.value as typeof form.role }))}
            options={[
              { value: "ELDER", label: "Elder" },
              { value: "CAREGIVER", label: "Caregiver" },
              { value: "TRUSTED_CONTACT", label: "Trusted Contact" },
            ]}
          />
          <Input
            label="Password"
            type="password"
            autoComplete="new-password"
            required
            hint="At least 8 characters"
            value={form.password}
            onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
          />
          <Input
            label="Confirm Password"
            type="password"
            autoComplete="new-password"
            required
            value={form.confirmPassword}
            onChange={(e) => setForm((f) => ({ ...f, confirmPassword: e.target.value }))}
          />

          {error && (
            <p role="alert" className="text-secondary text-emergency">
              {error}
            </p>
          )}

          <Button type="submit" variant="primary" size="lg" fullWidth isLoading={isSubmitting}>
            Register
          </Button>
        </form>

        <p className="mt-6 text-center text-secondary text-neutral-500">
          Already have an account?{" "}
          <Link href="/login" className="font-medium text-primary">
            Log in
          </Link>
        </p>
      </div>
    </main>
  );
}
