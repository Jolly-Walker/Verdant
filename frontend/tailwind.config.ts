import type { Config } from 'tailwindcss';

/**
 * Understory, by role. The only place a colour is written down: classes come
 * from here, CSS reads it through theme(), and code that needs a raw value
 * (WebGL, the wallet widgets, theme-color) imports `palette`.
 *
 * Contrast is measured against the floor it may sit on. Where a pairing is
 * missing from a comment, it fails 4.5:1.
 */
export const palette = {
  floor: {
    fern: '#22583c', // open ground: the page
    wet: '#143f2d', // a hollow: panels, dialogs, whatever is chosen
    bank: '#0b2416', // the dark under the edge: fields, troughs, tooltips, the dim behind a dialog
    step: '#2f6b4a', // a raised stone: secondary buttons, chips, hover at /50
    lift: '#377553', // step, hovered
  },
  lichen: {
    DEFAULT: '#eef3e2', // text on any floor
    soft: '#bfd3b8', // secondary text on fern, wet and bank, never on step
  },
  // Something you can do.
  foxglove: {
    DEFAULT: '#f0a3c6', // the filled action
    pale: '#f7bcd6', // the same as text on fern, wet or bank, and the filled action hovered
    ink: '#3a0c25', // text on either
  },
  // Debt, cost or risk.
  primrose: {
    DEFAULT: '#f6df7c', // text on any floor, or a fill
    ink: '#33290a', // text on the fill
  },
  // Something failed. Always with AlertIcon and words, never colour alone.
  rowan: {
    DEFAULT: '#9c3224', // the fill, under lichen text
    pale: '#ffb8a3', // text and outlines on fern, wet or bank
  },
  // Growth: how far along, how much is there. Never "good".
  moss: {
    DEFAULT: '#6d9f3f', // a filled amount
    shade: '#2b5a2c', // moss where none can be drawn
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
        // The bank stands over a hollow and the light comes from the upper left.
        hollow: `inset 7px 10px 16px -6px ${palette.floor.bank}`,
        // Menus, tooltips and anything else that floats above the floor.
        over: `0 14px 40px -8px ${palette.floor.bank}`,
      },
    },
  },
  plugins: [],
};
export default config;
