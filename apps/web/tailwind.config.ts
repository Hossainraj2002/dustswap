import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/lib/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  darkMode: "class",
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-inter)", "-apple-system", "BlinkMacSystemFont", "sans-serif"],
        editorial: ["var(--font-editorial)", "Iowan Old Style", "Georgia", "serif"],
        serif: ["var(--font-editorial)", "Iowan Old Style", "Georgia", "serif"],
        mono: ["var(--font-mono)", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      colors: {
        paper: {
          DEFAULT: "#F4EFE6",
          rag: "#FCFBF8",
          stone: "#EFE9DC",
          border: "#DDD5C7",
          strong: "#C5BBAE",
        },
        ink: {
          DEFAULT: "#161513",
          secondary: "#57524A",
          muted: "#7C756B",
        },
        cobalt: {
          50: "#EEF2FF",
          100: "#DCE5FF",
          200: "#BACBFF",
          300: "#8EA9FF",
          400: "#4F7BFF",
          500: "#1B4BFF",
          600: "#153ED9",
          700: "#1232AD",
          800: "#102A7A",
          900: "#0B1D54",
          DEFAULT: "#1B4BFF",
        },
        forest: {
          50: "#DFF2E8",
          100: "#C5E8D5",
          500: "#1C8755",
          600: "#157347",
          700: "#105937",
          DEFAULT: "#157347",
        },
        // Remap legacy brand tokens cleanly onto Editorial Cobalt & Warm Paper
        "dust-purple": {
          50: "#EEF2FF",
          100: "#DCE5FF",
          200: "#BACBFF",
          300: "#8EA9FF",
          400: "#4F7BFF",
          500: "#1B4BFF",
          600: "#153ED9",
          700: "#1232AD",
          800: "#102A7A",
          900: "#0B1D54",
          950: "#08143A",
          DEFAULT: "#1B4BFF",
        },
        "dust-blue": {
          50: "#EEF2FF",
          100: "#DCE5FF",
          200: "#BACBFF",
          300: "#8EA9FF",
          400: "#4F7BFF",
          500: "#1B4BFF",
          600: "#153ED9",
          700: "#1232AD",
          800: "#102A7A",
          900: "#0B1D54",
          950: "#08143A",
          DEFAULT: "#1B4BFF",
        },
        surface: {
          DEFAULT: "#F4EFE6",
          50: "#FCFBF8",
          100: "#EFE9DC",
          200: "#E4DDD0",
          300: "#DDD5C7",
          400: "#C5BBAE",
        },
      },
      backgroundImage: {
        "gradient-radial": "radial-gradient(var(--tw-gradient-stops))",
        "dust-gradient": "linear-gradient(180deg, #1B4BFF 0%, #153ED9 100%)",
        "dust-gradient-subtle":
          "linear-gradient(180deg, rgba(27,75,255,0.08) 0%, rgba(16,42,122,0.04) 100%)",
        "card-gradient": "linear-gradient(180deg, #FCFBF8 0%, #F9F6F0 100%)",
      },
      boxShadow: {
        paper: "0 2px 0 #DDD5C7",
        "paper-lg": "0 2px 0 #DDD5C7, 0 12px 32px rgba(22, 21, 19, 0.06)",
        "paper-dark": "0 2px 0 #0B0A09, 0 18px 40px rgba(0, 0, 0, 0.35)",
        cobalt: "0 2px 0 #102A7A, 0 8px 20px rgba(27, 75, 255, 0.22)",
        dust: "0 2px 0 #102A7A, 0 8px 20px rgba(27, 75, 255, 0.18)",
        "dust-lg": "0 2px 0 #102A7A, 0 12px 28px rgba(27, 75, 255, 0.24)",
        "dust-glow": "0 0 0 3px rgba(27, 75, 255, 0.18)",
        card: "0 2px 0 #DDD5C7, 0 8px 24px rgba(22, 21, 19, 0.05)",
        "card-hover": "0 3px 0 #C5BBAE, 0 14px 32px rgba(22, 21, 19, 0.08)",
      },
      animation: {
        "dust-float-1": "dustFloat1 20s ease-in-out infinite",
        "dust-float-2": "dustFloat2 25s ease-in-out infinite",
        "dust-float-3": "dustFloat3 30s ease-in-out infinite",
        "dust-float-4": "dustFloat4 22s ease-in-out infinite",
        "dust-float-5": "dustFloat5 28s ease-in-out infinite",
        "dust-float-6": "dustFloat6 18s ease-in-out infinite",
        shimmer: "shimmer 2s linear infinite",
        "fade-in": "fadeIn 0.4s ease-out",
        "slide-up": "slideUp 0.35s ease-out",
        "pulse-soft": "pulseSoft 3s ease-in-out infinite",
      },
      keyframes: {
        dustFloat1: {
          "0%, 100%": { transform: "translate(0, 0) scale(1)", opacity: "0.2" },
          "50%": { transform: "translate(-30px, -180px) scale(0.85)", opacity: "0.1" },
        },
        dustFloat2: {
          "0%, 100%": { transform: "translate(0, 0) scale(1)", opacity: "0.18" },
          "50%": { transform: "translate(40px, -220px) scale(0.8)", opacity: "0.08" },
        },
        dustFloat3: {
          "0%, 100%": { transform: "translate(0, 0) scale(1)", opacity: "0.16" },
          "50%": { transform: "translate(-40px, -200px) scale(0.9)", opacity: "0.08" },
        },
        dustFloat4: {
          "0%, 100%": { transform: "translate(0, 0)", opacity: "0.18" },
          "50%": { transform: "translate(-50px, -180px)", opacity: "0.1" },
        },
        dustFloat5: {
          "0%, 100%": { transform: "translate(0, 0)", opacity: "0.15" },
          "50%": { transform: "translate(50px, -180px)", opacity: "0.08" },
        },
        dustFloat6: {
          "0%, 100%": { transform: "translate(0, 0)", opacity: "0.14" },
          "50%": { transform: "translate(-30px, -180px)", opacity: "0.08" },
        },
        shimmer: {
          "0%": { backgroundPosition: "-200% 0" },
          "100%": { backgroundPosition: "200% 0" },
        },
        fadeIn: {
          "0%": { opacity: "0" },
          "100%": { opacity: "1" },
        },
        slideUp: {
          "0%": { opacity: "0", transform: "translateY(14px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        pulseSoft: {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0.72" },
        },
      },
      borderRadius: {
        "2xl": "1rem",
        "3xl": "1.25rem",
      },
    },
  },
  plugins: [],
};

export default config;
