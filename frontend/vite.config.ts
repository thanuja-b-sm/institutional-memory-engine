import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

const FRONTEND_ROOT = path.resolve(import.meta.dirname);
const REPO_ROOT = path.resolve(FRONTEND_ROOT, '..');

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
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:8000',
          changeOrigin: true,
        },
      },
    },
  };
});
