import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Providers } from "./providers";
import { Suspense } from "react";
import { PwaRegister } from "./pwa-register";
import { NavProgress } from "@/components/layout/NavProgress";
import { THEME_BOOT_SCRIPT } from "@/lib/theme";
import "./globals.css";

// Self-hosted at build time (no third-party font requests; fits the strict CSP).
// Brand Kit §4: Fraunces for headlines and big numbers, Nunito Sans for everything else.
const fraunces = localFont({
  src: "../../node_modules/@fontsource-variable/fraunces/files/fraunces-latin-full-normal.woff2",
  variable: "--font-display",
  weight: "100 900",
  display: "swap",
});

const nunitoSans = localFont({
  src: "../../node_modules/@fontsource-variable/nunito-sans/files/nunito-sans-latin-wght-normal.woff2",
  variable: "--font-sans",
  weight: "200 1000",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Sahaay · Geriatric Care Assistant",
  description: "Sahaay helps older parents live independently at home, with a gentle wristband, a voice companion and a trusted circle of people nearby.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icons/icon.svg" },
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Sahaay" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FBF6EF" },
    { media: "(prefers-color-scheme: dark)", color: "#1E1917" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${fraunces.variable} ${nunitoSans.variable}`} suppressHydrationWarning>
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
