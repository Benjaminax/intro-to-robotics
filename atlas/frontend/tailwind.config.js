/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        atlas: {
          bg: "#070B12",
          panel: "#0E1522",
          border: "#1D293D",
          accent: "#38BDF8",
          emerald: "#10B981",
          amber: "#F59E0B",
          danger: "#EF4444",
        },
      },
    },
  },
  plugins: [],
};
