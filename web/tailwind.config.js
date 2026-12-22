/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Instrument Sans"', "sans-serif"],
        mono: ['"IBM Plex Mono"', "monospace"]
      },
      colors: {
        ink: "#0A0A0A",
        paper: "#FFFFFF",
        stone: "#F5F5F5",
        hairline: "#E5E5E5",
        muted: "#666666"
      }
    }
  },
  plugins: []
};
