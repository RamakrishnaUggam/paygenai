import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          primary: "#091E53",
          secondary: "#174EA6",
          button: "#2476D2",
          accent: "#00C2E8",
          background: "#F5F8FC",
          surface: "#FFFFFF",
          border: "#D5DFEA",
        },
      },
      fontFamily: {
        sans: [
          "Inter",
          "system-ui",
          "-apple-system",
          "BlinkMacSystemFont",
          "Segoe UI",
          "Roboto",
          "sans-serif",
        ],
      },
      boxShadow: {
        corporate: "0 1px 3px 0 rgba(9, 30, 83, 0.06), 0 1px 2px -1px rgba(9, 30, 83, 0.04)",
      },
    },
  },
  plugins: [],
};

export default config;
