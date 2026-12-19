/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter Tight"', "system-ui", "-apple-system", "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "SFMono-Regular", "monospace"],
      },
      colors: {
        atlas: {
          bg: "#000000",
          panel: "#0A0A0D",
          elevated: "#121318",
          border: "#1F2229",
          accent: "#2563EB",
          blue: "#3B82F6",
          emerald: "#10B981",
          amber: "#F59E0B",
          danger: "#EF4444",
        },
      },
    },
  },
  plugins: [],
};
