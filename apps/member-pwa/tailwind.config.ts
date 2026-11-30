import type { Config } from 'tailwindcss';

export default {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        surface: '#080d18',
        panel: '#121a2b',
        accent: '#34d399',
      },
    },
  },
  plugins: [],
} satisfies Config;
