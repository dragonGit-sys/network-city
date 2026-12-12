import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: true,
    port: 3000,
    allowedHosts: true,
    // Transformasi awal seluruh graf main.js: tanpa ini, muat pertama di
    // browser baru (profil bersih) bisa lewat 15 dtk dan uji tangkapan layar gagal.
    warmup: {
      clientFiles: [
        './src/main.js',
        './src/render/*.js',
        './src/world/*.js',
        './src/ui/*.js',
        './src/state/*.js',
        './src/sim/*.js',
        './src/core/*.js',
        './src/util/*.js',
      ],
    },
    proxy: {
      '/lab': { target: 'ws://127.0.0.1:8787', ws: true },
    },
  },
  preview: {
    host: true,
    port: 3000,
    allowedHosts: true,
  },
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
  },
});
