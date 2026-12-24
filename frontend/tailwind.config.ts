import type { Config } from 'tailwindcss';

export const palette = {
  floor: {
    fern: '#17452f',
    wet: '#092619',
    bank: '#04130b',
    step: '#2a6345',
    lift: '#377553',
  },
  lichen: {
    DEFAULT: '#f6faef',
    soft: '#d0e0ca',
  },
  foxglove: {
    DEFAULT: '#f0a3c6',
    pale: '#f7bcd6',
    ink: '#3a0c25',
  },
  primrose: {
    DEFAULT: '#f6df7c',
    ink: '#33290a',
  },
  rowan: {
    DEFAULT: '#9c3224',
    pale: '#ffb8a3',
  },
  moss: {
    DEFAULT: '#6d9f3f',
    shade: '#33683a',
  },
} as const;

const config: Config = {
  content: ['./components/**/*.{js,ts,jsx,tsx,mdx}', './app/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: palette,
      fontFamily: {
        sans: ['var(--font-text)', 'sans-serif'],
        display: ['var(--font-display)', 'sans-serif'],
      },
      boxShadow: {
        hollow: `inset 7px 10px 16px -6px ${palette.floor.bank}`,
        over: `0 14px 40px -8px ${palette.floor.bank}`,
      },
    },
  },
  plugins: [],
};
export default config;
