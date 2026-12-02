import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const proxy = {
  '/api': { target: process.env.MEDIFACT_API_TARGET ?? 'http://127.0.0.1:8000' },
  '/health': { target: process.env.MEDIFACT_API_TARGET ?? 'http://127.0.0.1:8000' },
};

export default defineConfig({
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy },
  preview: { host: '127.0.0.1', strictPort: true, proxy },
  test: { environment: 'jsdom', setupFiles: './src/test/setup.ts', include: ['src/**/*.test.tsx'] },
});
