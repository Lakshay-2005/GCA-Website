"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { CheckCircle2, Eye, EyeOff, Lock, Mail, OctagonAlert, ServerCog } from "lucide-react";
import { useAuth, ROLE_HOME } from "@/lib/auth/AuthContext";
import { API_BASE_URL, ApiClientError } from "@/lib/api/client";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { Logo } from "@/components/brand/Logo";
import { BlushRibbons, Illustration, type IllustrationName } from "@/components/brand/Illustration";
import { ThemeToggle } from "@/components/layout/ThemeToggle";

const POINTS: { art: IllustrationName; tint: string; title: string; body: string }[] = [
  { art: "wristband", tint: "bg-info-light", title: "A gentle wristband", body: "A possible fall reaches a caregiver in seconds, with a countdown before family is told." },
  { art: "pill-organiser", tint: "bg-lavender-light", title: "Medicine, made simple", body: "Taken, later or skip: one tap, big buttons, a kind voice reminder." },
  { art: "caring-hands", tint: "bg-warning-light", title: "Private by design", body: "Elders choose exactly what their family can see." },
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
    <main className="grid min-h-screen bg-neutral-50 lg:grid-cols-[1.2fr_1fr]">
      <section aria-hidden="true" className="paper-grain relative hidden overflow-hidden bg-neutral-100 px-12 py-11 lg:flex lg:flex-col lg:justify-between xl:px-16">
        <BlushRibbons className="absolute -right-10 -top-6 h-56 w-[560px] rotate-180" />
        <BlushRibbons className="absolute -bottom-10 -left-16 h-48 w-[520px]" />
        <Logo size="lg" className="relative" />

        <div className="relative grid grid-cols-[1fr_auto] items-center gap-8">
          <div>
            <p className="text-[13px] font-extrabold uppercase tracking-[0.12em] text-primary">For families who care from near and far</p>
            <h2 className="mt-4 max-w-[13ch] text-[50px] font-semibold leading-[1.04] text-neutral-900 xl:text-[56px]">
              Live at home, <em className="font-medium italic text-primary">never alone.</em>
            </h2>
            <p className="mt-5 max-w-[42ch] text-[18px] leading-relaxed text-neutral-600">
              A wristband, a voice companion that speaks their language, and a trusted circle of people nearby.
            </p>
          </div>
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            className="relative isolate hidden h-[300px] w-[250px] xl:block"
          >
            <div className="leaf-frame absolute inset-0 translate-x-3 translate-y-3 bg-warning-light" />
            <div className="leaf-frame absolute inset-0 flex items-end justify-center overflow-hidden bg-primary-light">
              <Illustration name="person-nani" priority size={300} className="h-[86%] w-auto" />
            </div>
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.45, duration: 0.5 }}
              className="absolute -bottom-6 -left-12 flex items-center gap-2.5 rounded-pill bg-surface py-2 pl-2 pr-4 shadow-raised"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-success-light">
                <Illustration name="chai" size={64} className="h-7 w-7" />
              </span>
              <span className="text-[14px] font-bold text-neutral-900">Aap theek ho? <span className="font-semibold text-success">All okay</span></span>
            </motion.div>
          </motion.div>
        </div>

        <ul className="relative grid grid-cols-3 gap-4">
          {POINTS.map((p, i) => (
            <motion.li
              key={p.title}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.15 + i * 0.08, duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className="rounded-container border border-neutral-200/80 bg-surface p-5"
            >
              <span className={`leaf-frame-sm flex h-16 w-16 items-center justify-center ${p.tint}`}>
                <Illustration name={p.art} size={96} className="h-12 w-12" />
              </span>
              <span className="mt-4 block font-display text-[19px] font-semibold leading-snug text-neutral-900">{p.title}</span>
              <span className="mt-1 block text-[14px] leading-relaxed text-neutral-500">{p.body}</span>
            </motion.li>
          ))}
        </ul>
      </section>

      <section className="relative flex flex-col items-center justify-center overflow-hidden px-5 py-12">
        <BlushRibbons className="absolute -right-32 -top-4 h-40 w-[520px] rotate-180 lg:hidden" />
        <BlushRibbons className="absolute -bottom-8 -left-32 h-40 w-[520px] lg:hidden" />
        <div className="absolute right-5 top-5 z-10 w-36">
          <ThemeToggle />
        </div>
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }} className="relative w-full max-w-[400px]">
          <div className="mb-8">
            <Logo className="mb-8 lg:hidden" />
            <h1 className="text-[40px] font-semibold leading-tight text-neutral-900">Welcome back</h1>
            <p className="mt-1.5 text-[17px] text-neutral-500">Sign in to Geriatric Care Assistant to see how everyone is doing.</p>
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
