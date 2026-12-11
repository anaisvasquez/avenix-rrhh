import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// En desarrollo la app llama a rutas relativas /api/... y Vite las reenvía a la API (sin problemas de CORS).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://localhost:3000', changeOrigin: true },
    },
  },
  preview: {
    port: 4173,
    proxy: {
      '/api': { target: 'http://localhost:3000', changeOrigin: true },
    },
  },
});
