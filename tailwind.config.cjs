/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'PingFang SC', 'Microsoft YaHei', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        glow: '0 24px 70px rgba(15, 23, 42, .24), inset 0 0 0 1px rgba(255,255,255,.18)',
      },
    },
  },
  plugins: [],
};
