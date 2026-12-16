import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copia src/assets in dist/ affinché gli URL relativi alla root come
      // "/src/assets/images/..." continuino a risolversi in produzione. Non rimuovere.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // L'HMR è disabilitato in AI Studio tramite la variabile ambiente DISABLE_HMR.
      // Non modificare: il file watching è disabilitato per evitare sfarfallii durante le modifiche.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disabilita il file watching quando DISABLE_HMR è true per risparmiare CPU durante le modifiche.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
