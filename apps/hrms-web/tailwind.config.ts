import type { Config } from "tailwindcss";

export default {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: "#f6ead7",
        panel: "#fffaf2",
        primary: "#c81e1e",
        magenta: "#c026d3",
      },
      borderRadius: {
        lg: "14px",
      },
      boxShadow: {
        soft: "0 14px 44px rgba(17,24,39,.06)",
      },
    },
  },
  plugins: [],
} satisfies Config;

