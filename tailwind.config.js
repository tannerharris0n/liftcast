/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace']
      },
      colors: {
        bg: {
          DEFAULT: '#0D1117',
          alt: '#151B23',
          raised: '#1C232D'
        },
        border: {
          DEFAULT: '#30363D',
          subtle: '#21262D'
        },
        text: {
          DEFAULT: '#E6EDF3',
          muted: '#8B949E',
          dim: '#6E7681'
        },
        accent: {
          DEFAULT: '#F0B840',
          hover: '#E5A828',
          subtle: '#F0B84020'
        },
        ok: '#4DB870',
        info: '#5BA8F0',
        danger: '#F85149'
      },
      fontSize: {
        'display': ['4.5rem', { lineHeight: '1', letterSpacing: '-0.02em' }],
        'mega': ['8rem', { lineHeight: '1', letterSpacing: '-0.03em' }]
      }
    }
  },
  plugins: []
};
