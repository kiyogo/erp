import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';

export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [react()],
  css: {
    postcss: {
      plugins: [
        tailwindcss(),
        autoprefixer(),
      ],
    },
  },
  server: {
    port: 3011,
    strictPort: true,
    host: true,
    proxy: {
      '/api': {
        target: process.env.KIYO_API_TARGET || 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: Number(process.env.PORT || 3003),
    host: true,
    allowedHosts: true,
    proxy: {
      '/api': {
        target: process.env.KIYO_API_TARGET || 'http://127.0.0.1:4004',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
  },
});
