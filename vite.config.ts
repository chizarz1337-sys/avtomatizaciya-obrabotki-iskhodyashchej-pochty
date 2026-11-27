import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  root: fileURLToPath(new URL('./frontend/', import.meta.url)),
  base: './',
  plugins: [react()],
  server: {
    fs: { allow: [projectRoot] },
  },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
  },
});
