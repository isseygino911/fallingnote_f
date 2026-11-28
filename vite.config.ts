import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // keep the browser's Host so it matches Origin; the backend rejects writes where they differ
    proxy: { '/api': { target: 'http://localhost:3001', changeOrigin: false } },
  },
});
