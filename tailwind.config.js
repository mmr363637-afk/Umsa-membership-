/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        vazir: ['Vazirmatn', 'Tahoma', 'sans-serif'],
        script: ['"Great Vibes"', 'cursive'],
      },
      colors: {
        umsa: {
          teal: '#0e8fa8',
          tealDark: '#0b7285',
          tealLight: '#e6f4f7',
          red: '#e63946',
          navy: '#1d3557',
        },
      },
    },
  },
  plugins: [],
};
