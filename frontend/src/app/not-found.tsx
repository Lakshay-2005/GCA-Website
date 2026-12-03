import Link from "next/link";
import { Logo } from "@/components/brand/Logo";
import { LeafFrame } from "@/components/brand/Illustration";

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-7 bg-neutral-50 px-5 py-12 text-center">
      <Logo />
      <LeafFrame name="glasses" tint="lavender" className="h-44 w-56" />
      <div>
        <h1 className="text-page-heading text-neutral-900">We couldn&apos;t find that page</h1>
        <p className="mx-auto mt-2 max-w-sm text-body text-neutral-500">This address does not exist, or you may not have access to it.</p>
      </div>
      <Link href="/" className="pressable inline-flex min-h-[52px] items-center rounded-pill bg-primary px-7 text-[16px] font-bold text-white hover:bg-primary-hover">
        Go to my home screen
      </Link>
    </main>
  );
}
