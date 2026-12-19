import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  define: {
    __SKYLINE_PERSONAL_DATATERMS__: '[]',
  },
  server: {
    proxy: {
      '/mss-radar': {
        target: 'https://www.weather.gov.sg',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/mss-radar/, '/files/rainarea'),
      },
    },
  },
});
