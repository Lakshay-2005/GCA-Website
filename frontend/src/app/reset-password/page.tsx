"use client";

import { Suspense, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Lock } from "lucide-react";
import { AuthApi } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { LogoMark } from "@/components/brand/Logo";
import { BlushRibbons } from "@/components/brand/Illustration";

function ResetPasswordForm() {
  const params = useSearchParams();
  const router = useRouter();
  const token = params.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setIsSubmitting(true);
    try {
      await AuthApi.resetPassword(token, password);
      setSuccess(true);
      setTimeout(() => router.push("/login"), 2000);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Unable to reset your password right now.");
    } finally {
      setIsSubmitting(false);
    }
  }

  if (!token) {
    return <p className="text-body text-neutral-800">This reset link is missing a token. Please request a new one.</p>;
  }

  if (success) {
    return <p className="text-body text-success">Your password has been reset. Redirecting to log in…</p>;
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <Input label="New Password" type="password" icon={Lock} required hint="At least 8 characters" value={password} onChange={(e) => setPassword(e.target.value)} />
      <Input label="Confirm Password" type="password" icon={Lock} required value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
      {error && (
        <p role="alert" className="text-secondary text-emergency">
          {error}
        </p>
      )}
      <Button type="submit" variant="primary" size="lg" fullWidth isLoading={isSubmitting}>
        Reset Password
      </Button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-neutral-50 px-4">
      <BlushRibbons className="absolute -right-24 -top-10 h-56 w-[620px] rotate-180" />
      <BlushRibbons className="absolute -bottom-12 -left-24 h-52 w-[620px]" />
      <div className="relative w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <LogoMark className="mb-3 h-11 w-11" />
          <p className="text-page-heading text-neutral-900">Set a new password</p>
        </div>
        <div className="rounded-container border border-neutral-200 bg-surface p-6 shadow-raised">
          <Suspense fallback={null}>
            <ResetPasswordForm />
          </Suspense>
        </div>
        <p className="mt-6 text-center text-secondary text-neutral-500">
          <Link href="/login" className="font-semibold text-primary">
            Back to log in
          </Link>
        </p>
      </div>
    </main>
  );
}
