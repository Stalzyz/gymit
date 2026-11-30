import type { Config } from 'tailwindcss';

export default {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        surface: '#0b1020',
        panel: '#141b2e',
        accent: '#22d3a7',
      },
    },
  },
  plugins: [],
} satisfies Config;
