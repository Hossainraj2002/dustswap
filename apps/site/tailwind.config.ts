import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/app/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          "var(--font-inter)",
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "BlinkMacSystemFont",
          '"Segoe UI"',
          "sans-serif",
        ],
        editorial: [
          "var(--font-editorial)",
          "Georgia",
          "Cambria",
          '"Times New Roman"',
          "serif",
        ],
        mono: [
          "var(--font-mono)",
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "Monaco",
          "Consolas",
          "monospace",
        ],
      },
      colors: {
        ink: "#161513",
        cloud: "#F4EFE6",
        paper: "#F4EFE6",
        rag: "#FCFBF8",
        stone: "#EFE9DC",
        cobalt: "#1B4BFF",
        indigoDeep: "#102A7A",
        forest: "#157347",
        borderSoft: "#DDD5C7",
        borderStrong: "#C5BBAE",
      },
      boxShadow: {
        soft: "0 3px 0 #DDD5C7, 0 18px 46px rgba(22, 21, 19, 0.06)",
        card: "0 2px 0 #DDD5C7, 0 8px 22px rgba(22, 21, 19, 0.04)",
        lift: "0 2px 0 #102A7A, 0 10px 24px rgba(27, 75, 255, 0.16)",
      },
    },
  },
  plugins: [],
};

export default config;
