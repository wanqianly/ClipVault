import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

const CLIPPRO_UI_ROOT = path.resolve(__dirname, '..', '..', 'ClipPro', 'studio-ui');
const SHARED_NM = path.resolve(__dirname, 'node_modules');

export default defineConfig({
  root: path.join(CLIPPRO_UI_ROOT, 'src'),
  publicDir: path.join(CLIPPRO_UI_ROOT, 'public'),
  base: '/clippro-studio/',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      { find: '@pro', replacement: path.join(CLIPPRO_UI_ROOT, 'src') },
      { find: '@clipvault', replacement: path.resolve(__dirname, 'src/renderer') },
      { find: '@', replacement: path.resolve(__dirname, 'src/renderer') },
      // Zero-duplication dependency sharing with ClipVault/app/node_modules
      { find: /^react-dom(\/.*)?$/, replacement: `${path.join(SHARED_NM, 'react-dom').replace(/\\/g, '/')}$1` },
      { find: /^react(\/.*)?$/, replacement: `${path.join(SHARED_NM, 'react').replace(/\\/g, '/')}$1` },
      { find: /^lucide-react(\/.*)?$/, replacement: `${path.join(SHARED_NM, 'lucide-react').replace(/\\/g, '/')}$1` },
      { find: /^sonner(\/.*)?$/, replacement: `${path.join(SHARED_NM, 'sonner').replace(/\\/g, '/')}$1` },
      { find: /^motion(\/.*)?$/, replacement: `${path.join(SHARED_NM, 'motion').replace(/\\/g, '/')}$1` },
      { find: /^clsx(\/.*)?$/, replacement: `${path.join(SHARED_NM, 'clsx').replace(/\\/g, '/')}$1` },
    ],
  },
  server: {
    fs: {
      allow: [
        path.resolve(__dirname, '..'),
        path.resolve(__dirname, '..', '..', 'ClipPro'),
      ],
    },
  },
  build: {
    outDir: path.join(CLIPPRO_UI_ROOT, 'dist'),
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'vendor-react';
          if (/node_modules[\\/](motion|framer-motion)[\\/]/.test(id)) return 'vendor-motion';
          if (/node_modules[\\/](lucide-react|sonner|clsx)[\\/]/.test(id)) return 'vendor-ui';
          return undefined;
        },
      },
    },
  },
});
