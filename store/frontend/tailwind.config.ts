import type { Config } from "tailwindcss";

export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        canvas: "#09090B", panel: "#111114", field: "#18181B", line: "#27272A",
        ink: "#FAFAFA", muted: "#A1A1AA",
        ok: "#10B981", out: "#3B82F6", warn: "#F59E0B", crit: "#EF4444",
      },
      fontFamily: {
        sans: ["Inter Variable", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono Variable", "ui-monospace", "monospace"],
      },
    },
  },
  plugins: [],
} satisfies Config;
