import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    sourcemap: false,
    minify: 'esbuild',
    target: 'es2015',
  },
  server: {
    port: 3425,
    host: '0.0.0.0',
  },
});
