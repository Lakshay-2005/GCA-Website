import type { Config } from "tailwindcss";
import tailwindAnimate from "tailwindcss-animate";

const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

/**
 * Design tokens sourced from docs/12 Design System.
 * Components must consume these tokens rather than arbitrary hard-coded values (§29).
 */
const config: Config = {
  darkMode: "media",
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        // Neutrals, surfaces and status tints are CSS variables (globals.css) so the
        // caregiver and admin workspaces can run a dark theme from the same components.
        primary: { DEFAULT: "#2563EB", hover: "#1D4ED8", light: token("primary-light") },
        success: { DEFAULT: "#16A34A", light: token("success-light") },
        warning: { DEFAULT: "#D97706", light: token("warning-light") },
        emergency: { DEFAULT: "#DC2626", hover: "#B91C1C", light: token("emergency-light") },
        info: { DEFAULT: "#0284C7", light: token("info-light") },
        surface: token("surface"),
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
        sans: ["Inter", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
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
        "elder-body": ["19px", { lineHeight: "29px" }],
        "elder-heading": ["27px", { lineHeight: "35px", fontWeight: "700", letterSpacing: "-0.015em" }],
      },
      spacing: {
        "4xl": "64px",
      },
      borderRadius: {
        sm: "8px",
        md: "10px",
        card: "14px",
        container: "20px",
        pill: "999px",
      },
      boxShadow: {
        xs: "0 1px 2px 0 rgb(15 23 42 / 0.04)",
        card: "0 1px 2px 0 rgb(15 23 42 / 0.03), 0 1px 6px -2px rgb(15 23 42 / 0.06)",
        raised: "0 4px 10px -2px rgb(15 23 42 / 0.08), 0 2px 4px -2px rgb(15 23 42 / 0.05)",
        modal: "0 16px 32px -8px rgb(15 23 42 / 0.18), 0 4px 10px -4px rgb(15 23 42 / 0.08)",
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
