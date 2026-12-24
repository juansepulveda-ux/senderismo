// Colores, tamaños y espacios del sistema visual «Climbing Camp» (diseño de Stitch).
// Los nombres se usan tal cual en las vistas: bg-light-surface, text-headline-lg, p-gutter-md…
/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./*.html', './assets/js/**/*.js'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        'brand-orange': '#F97316',
        attention: '#854D0E',
        'on-attention': '#FFFFFF',
        'attention-container': '#FEF3C7',
        'on-attention-container': '#713F12',
        'light-primary': '#9B2F00',
        'light-on-primary': '#FFFFFF',
        'light-primary-container': '#C2410C',
        'light-on-primary-container': '#FFECE7',
        'light-secondary': '#2F5E4E',
        'light-on-secondary': '#FFFFFF',
        'light-secondary-container': '#D1FAE5',
        'light-on-secondary-container': '#064E3B',
        'light-tertiary': '#8E3C00',
        'light-on-tertiary': '#FFFFFF',
        'light-tertiary-container': '#FFDBCA',
        'light-on-tertiary-container': '#341100',
        'light-error': '#BA1A1A',
        'light-on-error': '#FFFFFF',
        'light-error-container': '#FFDAD6',
        'light-on-error-container': '#93000A',
        'light-background': '#FAF6F2',
        'light-on-background': '#1E1B17',
        'light-surface': '#FAF6F2',
        'light-surface-dim': '#E8E1DB',
        'light-surface-bright': '#FFFFFF',
        'light-surface-container-lowest': '#FFFFFF',
        'light-surface-container-low': '#F7EFE9',
        'light-surface-container': '#F0E8E1',
        'light-surface-container-high': '#E8E1DB',
        'light-surface-container-highest': '#DDD5CE',
        'light-on-surface': '#1E1B17',
        'light-on-surface-variant': '#4A4641',
        'light-outline': '#7B7671',
        'light-outline-variant': '#D6CFC9',
        'light-inverse-surface': '#292524',
        'light-inverse-on-surface': '#FAF6F2',
        'light-inverse-primary': '#FFB59D',
        'dark-primary': '#FF8D4B',
        'dark-on-primary': '#1E1B17',
        'dark-primary-container': '#C2410C',
        'dark-on-primary-container': '#FFECE7',
        'dark-secondary': '#85B5A2',
        'dark-on-secondary': '#002117',
        'dark-secondary-container': '#1F4F40',
        'dark-on-secondary-container': '#C9FCE6',
        'dark-tertiary': '#FFB690',
        'dark-on-tertiary': '#552100',
        'dark-tertiary-container': '#9D4300',
        'dark-on-tertiary-container': '#FFDBCA',
        'dark-error': '#DC2626',
        'dark-on-error': '#FFFFFF',
        'dark-error-container': '#93000A',
        'dark-on-error-container': '#FFDAD6',
        'dark-background': '#12110F',
        'dark-on-background': '#FAF6F2',
        'dark-surface': '#12110F',
        'dark-surface-dim': '#12110F',
        'dark-surface-bright': '#383430',
        'dark-surface-container-lowest': '#1A1815',
        'dark-surface-container-low': '#1E1B17',
        'dark-surface-container': '#26231E',
        'dark-surface-container-high': '#302C27',
        'dark-surface-container-highest': '#3B3731',
        'dark-on-surface': '#FAF6F2',
        'dark-on-surface-variant': '#E2DBD4',
        'dark-outline': '#A8A099',
        'dark-outline-variant': '#4A4641',
        'dark-inverse-surface': '#FAF6F2',
        'dark-inverse-on-surface': '#1E1B17',
        'dark-inverse-primary': '#9B2F00'
      },
      borderRadius: {
        sm: '6px',
        DEFAULT: '12px',
        md: '14px',
        lg: '16px',
        xl: '20px',
        full: '9999px'
      },
      spacing: {
        'gutter-xs': '4px',
        'gutter-sm': '8px',
        'gutter-md': '12px',
        'gutter-lg': '16px',
        'gutter-xl': '24px',
        section: '32px',
        'page-margin': '16px',
        'safe-top': 'max(20px, env(safe-area-inset-top))',
        'safe-bottom': 'max(10px, env(safe-area-inset-bottom))',
        'touch-min': '48px',
        'touch-route': '60px'
      },
      fontFamily: {
        display: ['"Montserrat"', 'sans-serif'],
        headline: ['"Montserrat"', 'sans-serif'],
        title: ['"Montserrat"', 'sans-serif'],
        body: ['"Inter"', 'sans-serif'],
        label: ['"Inter"', 'sans-serif'],
        mono: ['"Source Code Pro"', 'monospace']
      },
      fontSize: {
        'display-lg': ['36px', { lineHeight: '42px', letterSpacing: '-0.5px', fontWeight: '800' }],
        'display-lg-mobile': [
          '28px',
          { lineHeight: '34px', letterSpacing: '-0.5px', fontWeight: '800' }
        ],
        'headline-lg': [
          '26px',
          { lineHeight: '32px', letterSpacing: '-0.25px', fontWeight: '700' }
        ],
        'headline-md': ['20px', { lineHeight: '26px', letterSpacing: '-0.2px', fontWeight: '700' }],
        'headline-sm': ['18px', { lineHeight: '24px', letterSpacing: '0px', fontWeight: '700' }],
        'title-lg': ['17px', { lineHeight: '23px', letterSpacing: '0px', fontWeight: '600' }],
        'body-lg': ['16px', { lineHeight: '24px', letterSpacing: '0px', fontWeight: '400' }],
        'body-md': ['15px', { lineHeight: '22px', letterSpacing: '0px', fontWeight: '400' }],
        'body-sm': ['14px', { lineHeight: '20px', letterSpacing: '0px', fontWeight: '400' }],
        'label-lg': ['16px', { lineHeight: '20px', letterSpacing: '0px', fontWeight: '600' }],
        'label-md': ['14px', { lineHeight: '18px', letterSpacing: '0px', fontWeight: '600' }],
        'label-sm': ['13px', { lineHeight: '16px', letterSpacing: '0.1px', fontWeight: '600' }],
        'mono-md': ['15px', { lineHeight: '20px', letterSpacing: '0px', fontWeight: '600' }]
      },
      transitionDuration: {
        'state-change': '100ms',
        'surface-enter': '200ms',
        'surface-exit': '150ms'
      },
      transitionDelay: {
        'state-change': '0ms',
        'surface-enter': '0ms',
        'surface-exit': '0ms'
      },
      transitionTimingFunction: {
        'state-change': 'ease-out',
        'surface-enter': 'cubic-bezier(0.2, 0, 0, 1)',
        'surface-exit': 'cubic-bezier(0.3, 0, 1, 1)'
      }
    }
  },
  plugins: [require('@tailwindcss/forms'), require('@tailwindcss/container-queries')]
};
