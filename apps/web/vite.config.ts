import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const isTauri = !!process.env.TAURI_ENV_PLATFORM;

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // Offline-first web app. Disabled inside Tauri (the shell serves files itself).
    !isTauri &&
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.png', 'icons/*.png'],
        workbox: {
          // App shell only. The AI runtimes (WebLLM, ONNX/Whisper) and font subsets are
          // cached on first use instead, so installing the PWA stays light.
          globPatterns: ['**/*.{js,css,html,png,svg}', 'assets/inter-latin-wght-*.woff2'],
          globIgnores: ['**/mulWorker-*.js', '**/lib-*.js', '**/transformers*.js', '**/*.wasm'],
          maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
          navigateFallback: '/index.html',
          runtimeCaching: [
            {
              urlPattern: ({ url }) =>
                url.origin === self.location.origin &&
                /\/assets\/.*\.(js|wasm|woff2)$/.test(url.pathname),
              handler: 'CacheFirst',
              options: { cacheName: 'heuleum-lazy', expiration: { maxEntries: 200 } },
            },
          ],
        },
        manifest: {
          name: 'Heuleum Planner',
          short_name: 'Heuleum',
          description: 'Let your day flow.',
          theme_color: '#0B0B0F',
          background_color: '#0B0B0F',
          display: 'standalone',
          icons: [
            { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            {
              src: '/icons/icon-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any maskable',
            },
          ],
        },
      }),
  ],
  clearScreen: false,
  server: { port: 5173, strictPort: true },
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  build: {
    target: isTauri ? ['es2022', 'safari16'] : 'es2022',
    // Name every engine explicitly: with only an ES target the CSS minifier kept
    // just -webkit-backdrop-filter and Chromium lost the glass blur.
    cssTarget: ['chrome111', 'edge111', 'firefox115', 'safari16'],
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
  },
  optimizeDeps: { exclude: ['@mlc-ai/web-llm'] },
});
