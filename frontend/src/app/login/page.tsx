"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { BellRing, CheckCircle2, Eye, EyeOff, HeartPulse, Lock, Mail, OctagonAlert, Pill, ServerCog, ShieldCheck } from "lucide-react";
import { useAuth, ROLE_HOME } from "@/lib/auth/AuthContext";
import { API_BASE_URL, ApiClientError } from "@/lib/api/client";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { LogoMark } from "@/components/brand/Logo";
import { ThemeToggle } from "@/components/layout/ThemeToggle";

const POINTS = [
  { icon: BellRing, title: "Falls reach a caregiver in seconds", body: "With a live countdown before family is alerted." },
  { icon: Pill, title: "Medicine, made simple", body: "Taken, snooze or skip — one tap, big buttons." },
  { icon: ShieldCheck, title: "Private by design", body: "Elders choose exactly what their family can see." },
];

/** docs/13 §5.1 Login screen. Split brand panel on laptops, a clean single column on phones. */
export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // "slow" = the request is taking longer than a warm server needs (the free host may be waking up).
  const [phase, setPhase] = useState<"idle" | "slow" | "success">("idle");
  const slowTimer = useRef<number | undefined>(undefined);

  // Wake the backend while the user is still typing, and preload every dashboard so the
  // redirect after login is instant.
  useEffect(() => {
    fetch(`${API_BASE_URL}/health`, { cache: "no-store" }).catch(() => undefined);
    Object.values(ROLE_HOME).forEach((href) => router.prefetch(href));
    return () => window.clearTimeout(slowTimer.current);
  }, [router]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);
    setPhase("idle");
    slowTimer.current = window.setTimeout(() => setPhase("slow"), 2500);
    try {
      const user = await login(email, password);
      window.clearTimeout(slowTimer.current);
      setPhase("success");
      // Stay in the loading state until the dashboard replaces this page.
      router.replace(ROLE_HOME[user.role]);
    } catch (err) {
      window.clearTimeout(slowTimer.current);
      setPhase("idle");
      setIsSubmitting(false);
      if (err instanceof ApiClientError) {
        setError(err.code === "UNAUTHORIZED" ? "Invalid email or password." : err.message);
      } else {
        setError("Unable to reach the server. Please check your connection.");
      }
    }
  }

  return (
    <main className="grid min-h-screen bg-neutral-50 lg:grid-cols-[1.05fr_1fr]">
      <section aria-hidden="true" className="relative hidden overflow-hidden bg-[#14123a] p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -left-32 -top-32 h-[520px] w-[520px] rounded-full bg-indigo-500/40 blur-[120px]" />
        <div className="pointer-events-none absolute -bottom-40 right-[-120px] h-[460px] w-[460px] rounded-full bg-fuchsia-500/25 blur-[120px]" />
        <div className="relative flex items-center gap-3">
          <LogoMark className="h-10 w-10" />
          <span className="text-[20px] font-bold tracking-tight">GCA · Care &amp; Safety</span>
        </div>

        <div className="relative">
          <h2 className="max-w-md text-[44px] font-bold leading-[1.05] tracking-tight">Peace of mind for the people who matter most.</h2>
          <ul className="mt-10 flex flex-col gap-5">
            {POINTS.map((p, i) => (
              <motion.li key={p.title} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.15 + i * 0.08, duration: 0.45 }} className="flex gap-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/15">
                  <p.icon className="h-5 w-5" strokeWidth={2.25} />
                </span>
                <span>
                  <span className="block text-[17px] font-semibold">{p.title}</span>
                  <span className="block text-[15px] text-white/65">{p.body}</span>
                </span>
              </motion.li>
            ))}
          </ul>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4, duration: 0.5 }}
          className="relative flex max-w-sm items-center gap-4 rounded-[22px] bg-white/10 p-4 ring-1 ring-white/15 backdrop-blur"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-400/20 text-emerald-300">
            <HeartPulse className="h-6 w-6" />
          </span>
          <span>
            <span className="block text-[15px] font-semibold">Wearable online</span>
            <span className="block text-[13px] text-white/60">Heart rate and oxygen, every 20 seconds</span>
          </span>
        </motion.div>
      </section>

      <section className="relative flex flex-col items-center justify-center px-5 py-12">
        <div className="absolute right-5 top-5 w-36">
          <ThemeToggle />
        </div>
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }} className="w-full max-w-[400px]">
          <div className="mb-8">
            <LogoMark className="mb-6 h-12 w-12 lg:hidden" />
            <h1 className="text-[34px] font-bold leading-tight tracking-tight text-neutral-900">Welcome back</h1>
            <p className="mt-1 text-[16px] text-neutral-500">Sign in to Geriatric Care Assistant</p>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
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
                className="pr-12"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="pressable absolute bottom-1 right-1 flex h-10 w-10 items-center justify-center rounded-lg text-neutral-400 hover:text-neutral-700"
              >
                {showPassword ? <EyeOff className="h-[18px] w-[18px]" strokeWidth={2} /> : <Eye className="h-[18px] w-[18px]" strokeWidth={2} />}
              </button>
            </div>

            <div className="flex justify-end">
              <Link href="/forgot-password" className="text-[14px] font-semibold text-primary hover:underline">
                Forgot password?
              </Link>
            </div>

            <AnimatePresence>
              {error && (
                <motion.p
                  role="alert"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  className="flex items-center gap-2 overflow-hidden rounded-xl bg-emergency-light px-3.5 py-2.5 text-[14px] font-medium text-emergency"
                >
                  <OctagonAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {error}
                </motion.p>
              )}
            </AnimatePresence>

            <Button type="submit" variant="primary" size="lg" fullWidth isLoading={isSubmitting} disabled={isSubmitting}>
              {phase === "success" ? "Opening your dashboard…" : isSubmitting ? "Signing in…" : "Log in"}
            </Button>

            <AnimatePresence mode="wait">
              {phase === "slow" && (
                <motion.div
                  key="slow"
                  role="status"
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="overflow-hidden rounded-xl bg-primary-light/60 px-3.5 py-3 text-[14px] text-neutral-700"
                >
                  <span className="flex items-center gap-2 font-semibold text-neutral-900">
                    <ServerCog className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                    Waking up the server…
                  </span>
                  <span className="mt-0.5 block">After a quiet period the first sign-in can take up to a minute. Later ones are quick.</span>
                  <span className="mt-2.5 block h-1 overflow-hidden rounded-full bg-primary/15" aria-hidden="true">
                    <span className="indeterminate-bar block h-full w-1/3 rounded-full bg-primary" />
                  </span>
                </motion.div>
              )}
              {phase === "success" && (
                <motion.p
                  key="ok"
                  role="status"
                  initial={{ opacity: 0, scale: 0.98 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.2 }}
                  className="flex items-center justify-center gap-2 text-[14px] font-semibold text-success"
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Signed in
                </motion.p>
              )}
            </AnimatePresence>
          </form>

          <p className="mt-8 text-center text-[15px] text-neutral-500">
            Don&apos;t have an account?{" "}
            <Link href="/register" className="font-semibold text-primary hover:underline">
              Create one
            </Link>
          </p>
        </motion.div>
      </section>
    </main>
  );
}
