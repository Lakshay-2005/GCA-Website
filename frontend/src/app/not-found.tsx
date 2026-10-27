import Link from "next/link";
import { Compass } from "lucide-react";
import { LogoMark } from "@/components/brand/Logo";

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-5 bg-neutral-50 px-4 text-center">
      <LogoMark className="h-10 w-10" />
      <Compass className="h-8 w-8 text-neutral-400" aria-hidden="true" />
      <div>
        <h1 className="text-page-heading text-neutral-900">Page not found</h1>
        <p className="mt-1 text-body text-neutral-600">This address does not exist, or you may not have access to it.</p>
      </div>
      <Link href="/" className="inline-flex min-h-touch items-center rounded-md bg-primary px-5 font-medium text-white hover:bg-primary-hover">
        Go to my home screen
      </Link>
    </main>
  );
}
