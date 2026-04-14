import type { Config } from "tailwindcss";

export default {
  content: ["./src/renderer/index.html", "./src/renderer/src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        surface: "#f9f9fe",
        "surface-dim": "#e4e7f0",
        "surface-container-low": "#f3f3f8",
        "surface-container": "#ededf2",
        "surface-container-high": "#e7e9f2",
        "surface-container-highest": "#ffffff",
        "on-surface": "#151821",
        "on-surface-variant": "#5f6676",
        primary: "#0058bc",
        "primary-container": "#0070eb",
        secondary: "#0f6bff",
        "secondary-container": "#dce8ff",
        outline: "#8b94a6",
        "outline-variant": "#c1c6d7",
        danger: "#ba1a1a"
      },
      fontFamily: {
        sans: ["Inter", "-apple-system", "BlinkMacSystemFont", "SF Pro Text", "sans-serif"],
        display: ["Inter", "-apple-system", "BlinkMacSystemFont", "SF Pro Display", "sans-serif"],
        mono: ["SFMono-Regular", "Menlo", "Monaco", "Consolas", "monospace"]
      },
      boxShadow: {
        ambient: "0 20px 40px rgba(26, 28, 31, 0.08)",
        glow: "0 0 0 1px rgba(0, 88, 188, 0.14), 0 20px 40px rgba(0, 88, 188, 0.10)"
      }
    }
  },
  plugins: []
} satisfies Config;
