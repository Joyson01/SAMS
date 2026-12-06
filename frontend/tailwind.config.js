/** @type {import('tailwindcss').Config} */
const color = name => `rgb(var(--${name}) / <alpha-value>)`;
const sizes = ['caption', 'xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl'];
const palette = [
  'background', 'surface', 'surface-muted', 'surface-strong', 'text', 'text-muted',
  'border', 'control-border', 'primary', 'primary-foreground', 'primary-soft', 'primary-border',
  'success', 'success-soft', 'success-border', 'success-fill',
  'warning', 'warning-soft', 'warning-border', 'warning-fill',
  'danger', 'danger-soft', 'danger-border', 'danger-fill',
  'info', 'info-soft', 'info-border', 'info-fill',
  'action', 'action-hover', 'on-solid', 'scrim', 'auth-brand', 'auth-muted',
  'camera-canvas', 'camera-control', 'camera-muted',
];
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: { sans: 'var(--font-sans)', mono: 'var(--font-mono)' },
      letterSpacing: { tight: 'var(--tracking-heading)' },
      fontSize: Object.fromEntries(sizes.map(size => [
        size, [`var(--type-${size})`, ['caption', 'xs', 'sm', 'base'].includes(size) ? 'var(--leading-copy)' : 'var(--leading-heading)'],
      ])),
      colors: {
        ...Object.fromEntries(palette.map(name => [name, color(name)])),
        muted: color('text-muted'),
        foreground: color('text'),
      },
      spacing: Object.fromEntries(
        [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60, 64, 72, 80, 96]
          .map(step => [step, `calc(var(--space-unit) * ${step})`]),
      ),
      borderRadius: {
        sm: 'var(--radius-xs)', DEFAULT: 'var(--radius-sm)', md: 'var(--radius-md)',
        lg: 'var(--radius-lg)', xl: 'var(--radius-xl)', '2xl': 'var(--radius-2xl)',
        '3xl': 'var(--radius-3xl)', full: 'var(--radius-pill)',
      },
      boxShadow: {
        '2xs': 'var(--shadow-card)', xs: 'var(--shadow-control)', sm: 'var(--shadow-control)',
        DEFAULT: 'var(--shadow-control)', md: 'var(--shadow-popover)', lg: 'var(--shadow-popover)',
        xl: 'var(--shadow-dialog)', '2xl': 'var(--shadow-dialog)',
      },
    },
  },
  plugins: [],
};
