import type { Config } from "tailwindcss";
import tailwindAnimate from "tailwindcss-animate";

const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

/**
 * Design tokens: the Sahaay Brand Kit (Brand Kit/tokens.css), mapped onto semantic roles.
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
        peach: token("peach"),
        lavender: { DEFAULT: token("lavender"), light: token("lavender-light") },
        surface: { DEFAULT: token("surface"), 2: token("surface-2") },
        /** Fixed warm ink for chrome that is dark in every theme (tooltips, toasts, overlays). */
        ink: "#2A2220",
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
        sans: ["var(--font-sans)", "Noto Sans Devanagari", "Noto Sans Gurmukhi", "system-ui", "sans-serif"],
        warm: ["var(--font-sans)", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "Noto Serif Devanagari", "Georgia", "serif"],
      },
      fontSize: {
        // Headline sizes render in Fraunces (globals.css); body sizes in Nunito Sans.
        display: ["34px", { lineHeight: "40px", fontWeight: "600", letterSpacing: "-0.01em" }],
        "page-heading": ["30px", { lineHeight: "36px", fontWeight: "600", letterSpacing: "-0.01em" }],
        "section-heading": ["23px", { lineHeight: "30px", fontWeight: "600" }],
        "card-heading": ["18px", { lineHeight: "26px", fontWeight: "600" }],
        stat: ["36px", { lineHeight: "40px", fontWeight: "600", letterSpacing: "-0.01em" }],
        "stat-sm": ["25px", { lineHeight: "30px", fontWeight: "600" }],
        body: ["16px", { lineHeight: "25px" }],
        secondary: ["14px", { lineHeight: "20px" }],
        caption: ["12.5px", { lineHeight: "17px" }],
        overline: ["11.5px", { lineHeight: "14px", fontWeight: "800", letterSpacing: "0.08em" }],
        "elder-body": ["20px", { lineHeight: "31px" }],
        "elder-heading": ["31px", { lineHeight: "38px", fontWeight: "600", letterSpacing: "-0.01em" }],
        "elder-display": ["42px", { lineHeight: "48px", fontWeight: "600", letterSpacing: "-0.015em" }],
        hero: ["60px", { lineHeight: "64px", fontWeight: "600", letterSpacing: "-0.02em" }],
      },
      spacing: {
        "4xl": "64px",
      },
      borderRadius: {
        sm: "8px",
        md: "10px",
        card: "24px",
        container: "28px",
        sheet: "28px",
        pill: "999px",
      },
      boxShadow: {
        xs: "0 1px 2px 0 rgb(42 34 32 / 0.05)",
        card: "0 1px 2px 0 rgb(42 34 32 / 0.04), 0 2px 12px -4px rgb(42 34 32 / 0.06)",
        raised: "0 8px 24px -8px rgb(42 34 32 / 0.14), 0 2px 6px -2px rgb(42 34 32 / 0.06)",
        modal: "0 24px 48px -12px rgb(42 34 32 / 0.28), 0 4px 12px -4px rgb(42 34 32 / 0.1)",
        bar: "0 10px 30px -10px rgb(42 34 32 / 0.25), 0 1px 3px rgb(42 34 32 / 0.08)",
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
