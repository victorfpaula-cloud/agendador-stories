import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/app/**/*.{ts,tsx}",
    "./src/components/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#f2f6ff",
          100: "#e6edff",
          300: "#a9b8ff",
          500: "#4f6bff",
          600: "#3d54e0",
          700: "#2e40b3",
          800: "#233088",
        },
        // Tinta (texto/ícones escuros) e fundo do app — mesmos tons do protótipo aprovado.
        ink: "#0B1030",
        canvas: "#F3F5FB",
      },
      boxShadow: {
        // Sombra suave padrão dos cartões (substitui a shadow-sm cinza do Tailwind).
        sm: "0 1px 2px rgba(11,16,48,0.05), 0 6px 20px rgba(11,16,48,0.04)",
        sheet: "0 -10px 40px rgba(11,16,48,0.18)",
      },
      borderRadius: {
        xl2: "1.25rem",
      },
      keyframes: {
        "sheet-up": {
          "0%": { opacity: "0", transform: "translateY(24px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "pop-in": {
          "0%": { opacity: "0", transform: "scale(0.85)" },
          "100%": { opacity: "1", transform: "scale(1)" },
        },
      },
      animation: {
        "pop-in": "pop-in 0.45s ease-out",
        "sheet-up": "sheet-up 0.22s ease-out",
      },
    },
  },
  plugins: [],
};

export default config;
