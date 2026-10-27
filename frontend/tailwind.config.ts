import type { Config } from "tailwindcss";
import tailwindAnimate from "tailwindcss-animate";

const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

/**
 * Design tokens sourced from docs/12 Design System.
 * Components must consume these tokens rather than arbitrary hard-coded values (§29).
 */
const config: Config = {
  darkMode: ["selector", '[data-theme="dark"]'],
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        // Neutrals, surfaces and status tints are CSS variables (globals.css) so the
        // caregiver and admin workspaces can run a dark theme from the same components.
        primary: { DEFAULT: token("primary"), hover: token("primary-hover"), light: token("primary-light") },
        success: { DEFAULT: token("success"), light: token("success-light") },
        warning: { DEFAULT: token("warning"), light: token("warning-light") },
        emergency: { DEFAULT: token("emergency"), hover: token("emergency-hover"), light: token("emergency-light") },
        info: { DEFAULT: token("info"), light: token("info-light") },
        surface: { DEFAULT: token("surface"), 2: token("surface-2") },
        /** Fixed deep slate for chrome that is dark in every theme (sidebar, toasts, overlays). */
        ink: "#0F172A",
        neutral: {
          50: token("n-50"),
          100: token("n-100"),
          200: token("n-200"),
          300: token("n-300"),
          400: token("n-400"),
          500: token("n-500"),
          600: token("n-600"),
          700: token("n-700"),
          800: token("n-800"),
          900: token("n-900"),
        },
      },
      fontFamily: {
        sans: ["var(--font-inter)", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
        elder: ["var(--font-atkinson)", "var(--font-inter)", "sans-serif"],
      },
      fontSize: {
        display: ["32px", { lineHeight: "40px", fontWeight: "700", letterSpacing: "-0.02em" }],
        "page-heading": ["28px", { lineHeight: "36px", fontWeight: "700", letterSpacing: "-0.015em" }],
        "section-heading": ["22px", { lineHeight: "30px", fontWeight: "600", letterSpacing: "-0.01em" }],
        "card-heading": ["18px", { lineHeight: "26px", fontWeight: "600" }],
        stat: ["34px", { lineHeight: "38px", fontWeight: "700", letterSpacing: "-0.02em" }],
        "stat-sm": ["24px", { lineHeight: "30px", fontWeight: "700", letterSpacing: "-0.01em" }],
        body: ["16px", { lineHeight: "24px" }],
        secondary: ["14px", { lineHeight: "20px" }],
        caption: ["12px", { lineHeight: "16px" }],
        overline: ["11px", { lineHeight: "14px", fontWeight: "600", letterSpacing: "0.06em" }],
        "elder-body": ["20px", { lineHeight: "30px" }],
        "elder-heading": ["30px", { lineHeight: "38px", fontWeight: "700", letterSpacing: "-0.015em" }],
        "elder-display": ["40px", { lineHeight: "46px", fontWeight: "700", letterSpacing: "-0.02em" }],
        hero: ["56px", { lineHeight: "60px", fontWeight: "700", letterSpacing: "-0.03em" }],
      },
      spacing: {
        "4xl": "64px",
      },
      borderRadius: {
        sm: "8px",
        md: "10px",
        card: "18px",
        container: "24px",
        sheet: "28px",
        pill: "999px",
      },
      boxShadow: {
        xs: "0 1px 2px 0 rgb(24 23 21 / 0.05)",
        card: "0 1px 2px 0 rgb(24 23 21 / 0.04), 0 2px 12px -4px rgb(24 23 21 / 0.06)",
        raised: "0 8px 24px -8px rgb(24 23 21 / 0.14), 0 2px 6px -2px rgb(24 23 21 / 0.06)",
        modal: "0 24px 48px -12px rgb(24 23 21 / 0.28), 0 4px 12px -4px rgb(24 23 21 / 0.1)",
        bar: "0 10px 30px -10px rgb(24 23 21 / 0.25), 0 1px 3px rgb(24 23 21 / 0.08)",
        "inset-hi": "inset 0 1px 0 rgb(255 255 255 / 0.18)",
      },
      minHeight: {
        touch: "44px",
        "touch-elder": "56px",
      },
    },
  },
  plugins: [tailwindAnimate],
};

export default config;
