import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        // pastel-spring operational palette
        base: {
          900: "#0e1117",
          800: "#151a23",
          700: "#1c232f",
          600: "#27303d",
          500: "#3a4456",
        },
        good: { DEFAULT: "#7fdca4", soft: "#bdeccf" },
        warn: { DEFAULT: "#f4c87a", soft: "#f9e2b8" },
        crit: { DEFAULT: "#f08a8a", soft: "#f7bcbc" },
        cat: {
          agent: "#9db8f6",
          server: "#f4a98c",
          browser: "#c5a3f0",
          runtime: "#7fdca4",
          db: "#f4c87a",
          system: "#7c8aa3",
          other: "#5a6678",
        },
      },
      fontFamily: {
        mono: ["var(--font-mono)", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      keyframes: {
        breathe: {
          "0%, 100%": { opacity: "1", transform: "scale(1)" },
          "50%": { opacity: "0.55", transform: "scale(0.9)" },
        },
      },
      animation: {
        breathe: "breathe 2.2s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};

export default config;
