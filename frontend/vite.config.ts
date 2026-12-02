import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

const FRONTEND_ROOT = path.resolve(import.meta.dirname);
const REPO_ROOT = path.resolve(FRONTEND_ROOT, '..');
const NEXORA_DATA_DIR = path.resolve(REPO_ROOT, 'data', 'sample', 'nexora');

export default defineConfig(() => {
  return {
    envDir: REPO_ROOT,
    envPrefix: 'VITE_',
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(FRONTEND_ROOT, 'src'),
      },
    },
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      fs: {
        allow: [FRONTEND_ROOT, NEXORA_DATA_DIR],
      },
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:8000',
          changeOrigin: true,
        },
      },
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
