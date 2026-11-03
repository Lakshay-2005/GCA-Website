import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Providers } from "./providers";
import { Suspense } from "react";
import { PwaRegister } from "./pwa-register";
import { NavProgress } from "@/components/layout/NavProgress";
import { THEME_BOOT_SCRIPT } from "@/lib/theme";
import "./globals.css";

// Self-hosted at build time (no third-party font requests; fits the strict CSP).
// Plus Jakarta Sans: friendly but crisp, for the caregiver/admin consoles and sign-in.
const jakarta = localFont({
  src: "../../node_modules/@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2",
  variable: "--font-ui",
  weight: "200 800",
  display: "swap",
});

// Nunito: rounded, warm and highly readable at large sizes, for elders and family.
const nunito = localFont({
  src: "../../node_modules/@fontsource-variable/nunito/files/nunito-latin-wght-normal.woff2",
  variable: "--font-warm",
  weight: "200 1000",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Geriatric Care Assistant",
  description: "A privacy-first elderly monitoring platform for caregivers, elders, and trusted contacts.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icons/icon.svg" },
  appleWebApp: { capable: true, statusBarStyle: "default", title: "GCA" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F7F6F3" },
    { media: "(prefers-color-scheme: dark)", color: "#0B0C0F" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${jakarta.variable} ${nunito.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body>
        <Suspense fallback={null}>
          <NavProgress />
        </Suspense>
        <Providers>{children}</Providers>
        <PwaRegister />
      </body>
    </html>
  );
}
