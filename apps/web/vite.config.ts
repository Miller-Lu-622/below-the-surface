import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// VITE_API_URL set  → the app talks to the gateway (microservices mode).
// VITE_API_URL unset → static mode: one JSON snapshot + the shared domain/search code in the browser.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': { target: process.env.GATEWAY_URL ?? 'http://127.0.0.1:4000', changeOrigin: true } },
  },
  build: { sourcemap: true, chunkSizeWarningLimit: 700 },
});
