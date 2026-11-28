import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    // keep the browser's Host so it matches Origin; the sheet backend rejects writes where they differ
    proxy: { '/api': { target: 'http://localhost:3011', changeOrigin: false } },
  },
});
