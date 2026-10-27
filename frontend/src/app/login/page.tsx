"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Lock, Mail } from "lucide-react";
import { useAuth, ROLE_HOME } from "@/lib/auth/AuthContext";
import { ApiClientError } from "@/lib/api/client";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { LogoMark } from "@/components/brand/Logo";

/** docs/13 §5.1 Login screen. */
export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      const user = await login(email, password);
      router.push(ROLE_HOME[user.role]);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.code === "UNAUTHORIZED" ? "Invalid email or password." : err.message);
      } else {
        setError("Unable to reach the server. Please check your connection.");
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-neutral-50 bg-[radial-gradient(ellipse_at_top,_theme(colors.primary.light)_0%,_transparent_55%)] px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <LogoMark className="mb-3 h-12 w-12" />
          <p className="text-page-heading text-neutral-900">Welcome back</p>
          <p className="text-secondary text-neutral-500">Sign in to Geriatric Care Assistant</p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4 rounded-container border border-neutral-200 bg-surface p-6 shadow-raised">
          <Input label="Email" type="email" icon={Mail} autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <div className="relative">
            <Input
              label="Password"
              icon={Lock}
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="pr-10"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute right-3 top-9 text-neutral-400 hover:text-neutral-600"
            >
              {showPassword ? <EyeOff className="h-4 w-4" strokeWidth={2} /> : <Eye className="h-4 w-4" strokeWidth={2} />}
            </button>
          </div>

          {error && (
            <p role="alert" className="text-secondary text-emergency">
              {error}
            </p>
          )}

          <Button type="submit" variant="primary" size="lg" fullWidth isLoading={isSubmitting}>
            Log In
          </Button>

          <Link href="/forgot-password" className="text-center text-secondary font-medium text-primary">
            Forgot password?
          </Link>
        </form>

        <p className="mt-6 text-center text-secondary text-neutral-500">
          Don&apos;t have an account?{" "}
          <Link href="/register" className="font-semibold text-primary">
            Register
          </Link>
        </p>
      </div>
    </main>
  );
}
