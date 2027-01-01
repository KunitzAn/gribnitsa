import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  // Комнаты для игры с другом живут в Worker: `npm run dev:api` рядом с `npm run dev`
  server: { proxy: { '/api': { target: 'http://localhost:8788', ws: true } } },
  build: { chunkSizeWarningLimit: 900 },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      // Иконки нужны только при установке, в офлайн-копии они лишние (как в Focus)
      includeManifestIcons: false,
      manifest: {
        name: 'Грибница 4:19',
        short_name: 'Грибница',
        description: 'Пошаговая игра про две светящиеся грибницы под ночным лесом',
        lang: 'ru',
        start_url: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#0a0618',
        theme_color: '#0a0618',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        navigateFallback: '/index.html',
        // Под /api/ будет игра с другом, её из кэша отдавать нельзя
        navigateFallbackDenylist: [/^\/api\//],
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        globIgnores: ['icons/**'],
      },
    }),
  ],
})
