/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        background: "#FAFAFC",
        surface: "#FFFFFF",
        border: "#E6E6ED",
        "text-primary": "#17171F",
        "text-secondary": "#72727F",
        accent: "#3878FA",
        "accent-hover": "#2961DE",
        blunder: "#E84D4D",
        mistake: "#F29926",
        inaccuracy: "#EDCC33",
        success: "#33B87A",
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
      },
      borderRadius: {
        card: "14px",
        input: "10px",
      },
      boxShadow: {
        card: "0 4px 16px rgba(0,0,0,0.06)",
      },
    },
  },
  plugins: [],
};
