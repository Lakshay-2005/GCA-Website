"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Mail, MailCheck } from "lucide-react";
import { AuthApi } from "@/lib/api/endpoints";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { LogoMark } from "@/components/brand/Logo";
import { BlushRibbons } from "@/components/brand/Illustration";

/** docs/13 §7 Forgot Password. Never reveals whether an account exists. */
export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      await AuthApi.forgotPassword(email);
    } finally {
      setIsSubmitting(false);
      setSubmitted(true);
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-neutral-50 px-4">
      <BlushRibbons className="absolute -right-24 -top-10 h-56 w-[620px] rotate-180" />
      <BlushRibbons className="absolute -bottom-12 -left-24 h-52 w-[620px]" />
      <div className="relative w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <LogoMark className="mb-3 h-11 w-11" />
          <p className="text-page-heading text-neutral-900">Reset your password</p>
        </div>

        <div className="rounded-container border border-neutral-200 bg-surface p-6 shadow-raised">
          {submitted ? (
            <div className="flex flex-col items-center gap-2 text-center">
              <MailCheck className="h-8 w-8 text-success" strokeWidth={1.75} aria-hidden="true" />
              <p className="text-body text-neutral-800">
                If an account with that email exists, we&apos;ve sent a password reset link. Please check your inbox.
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
              <Input label="Email" type="email" icon={Mail} autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
              <Button type="submit" variant="primary" size="lg" fullWidth isLoading={isSubmitting}>
                Send Reset Link
              </Button>
            </form>
          )}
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
