import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // Relative asset paths so the build also works from a sub-path (GitHub Pages: /my-music-lab/)
  base: './',
  plugins: [react()],
  optimizeDeps: { exclude: ['verovio'] },
  test: { environment: 'node', include: ['tests/**/*.test.ts'], testTimeout: 30000 },
} as any);
