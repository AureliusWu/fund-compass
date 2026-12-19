import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'
import Components from 'unplugin-vue-components/vite'
import { VantResolver } from '@vant/auto-import-resolver'
import { fileURLToPath, URL } from 'node:url'
import { loadOverview } from './tools/overview'

// 部署在 GitHub Pages 子路径下：https://aureliuswu.github.io/fund-compass/
export default defineConfig({
  base: '/fund-compass/',
  define: {
    __RANK_OVERVIEW__: JSON.stringify(loadOverview(fileURLToPath(new URL('./public/data/screener', import.meta.url)))),
  },
  css: {
    postcss: {
      plugins: [{
        postcssPlugin: 'local-vant-icons',
        Declaration: {
          src(decl) {
            // Vant includes WOFF2 in its CSS. Its external fallback violates this app's CSP.
            if (decl.value.startsWith('url(data:font/woff2') && decl.value.includes('at.alicdn.com')) {
              decl.value = decl.value.split(',url(//at.alicdn.com/')[0]
            }
          },
        },
      }],
    },
  },
  plugins: [
    vue(),
    // Vant 组件与样式均按页面需要自动引入，避免整套组件样式阻塞首屏。
    Components({ resolvers: [VantResolver({ importStyle: true })] }),
    VitePWA({
      registerType: 'autoUpdate',
      // Registration is an audited same-origin script in public/registerSW.js.
      // Keep plugin injection disabled so CSP never needs inline JavaScript and
      // the registration can force a network update check during rollouts.
      injectRegister: false,
      // Manifest icons otherwise bypass globIgnores as additional entries.
      includeManifestIcons: false,
      workbox: {
        // A newly downloaded worker must not wait behind a long-lived installed
        // PWA window. It claims old clients; registerSW.js performs one guarded
        // reload so already-running code moves to the new asset contract.
        skipWaiting: true,
        clientsClaim: true,
        // 大的富集/排行数据不进安装期预缓存，改运行时按需缓存
        globIgnores: ['**/data/**', '**/assets/echarts-*.js', '**/pwa-*.png'],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/api'),
            handler: 'NetworkOnly',
          },
          {
            // A changed snapshot gets new chunk URLs. Reopening the same
            // snapshot should only revalidate the manifest, not every chunk.
            urlPattern: ({ url, sameOrigin }) => sameOrigin
              && /\/data\/(?:screener|managers)\/part-\d{3}-[0-9a-f]{12}\.json$/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'fc-static-parts-v2',
              expiration: { maxEntries: 90, maxAgeSeconds: 60 * 60 * 24 * 14 },
              // Avoid permanently caching a truncated file or a 200 HTML
              // error. Readers still check the full SHA-256 and record schema.
              plugins: [{
                requestWillFetch: async ({ request }) => new Request(request, { cache: 'no-store' }),
                cacheWillUpdate: async ({ request, response }) => {
                  if (response.status !== 200) return null
                  const match = /-([0-9a-f]{12})\.json$/.exec(new URL(request.url).pathname)
                  if (!match) return null
                  const hash = await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer())
                  const prefix = Array.from(new Uint8Array(hash, 0, 6), b => b.toString(16).padStart(2, '0')).join('')
                  return prefix === match[1] ? response : null
                },
              }],
            },
          },
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin
              && /\/data\/(?:screener|managers)\/manifest\.json$/.test(url.pathname),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'fc-static-manifests-v2',
              networkTimeoutSeconds: 2,
              expiration: { maxEntries: 2, maxAgeSeconds: 60 * 60 * 24 * 7 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.includes('/data/'),
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'fc-data-v8',
              expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 7 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // 大型图表引擎和安装图标按需下载，避免阻塞 Service Worker 首次安装。
            urlPattern: ({ url }) => url.pathname.includes('/assets/echarts-')
              || url.pathname.includes('/assets/river-')
              || /\/pwa-\d+x\d+\.png$/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'fc-heavy-assets',
              expiration: { maxEntries: 12, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      includeAssets: ['favicon.png', 'apple-touch-icon.png'],
      manifest: {
        name: '司南基金',
        short_name: '司南基金',
        lang: 'zh-CN',
        description: '司南基金 v8.0.0 · 个人基金选基与择时辅助工具',
        theme_color: '#116859',
        background_color: '#F4F7F7',
        display: 'standalone',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      }
    })
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) }
  },
  build: {
    // Chart engine stays outside the initial application and the service worker pre-cache.
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        onlyExplicitManualChunks: true,
        // echarts + 其渲染内核 zrender 多页共用，单独成块：浏览器可长期缓存，不重复打进各页 chunk
        manualChunks(id) {
          // Keep frequently co-loaded controls together. Leave workspace
          // codecs and heavy charts behind their explicit imports.
          if (id.includes('vite/preload-helper')) return 'framework'
          if (/node_modules\/(?:@vue|vue|vue-router|pinia|@vant\/use)\//.test(id)) return 'framework'
          // A style entry can pull a font or a popup into a route that never
          // renders either. Let Vite trace those imports at the route level.
          if (id.includes('/vant/es/') && id.includes('/style/')) return
          if (id.includes('/vant/es/icon/index.css')) return 'ui-icons'
          if (/node_modules\/vant\/es\/(?:utils|composables|locale|badge|icon|loading|overlay|popup|toast|config-provider|sticky|col|row)\//.test(id)) return 'framework'
          if (/node_modules\/vant\/es\/(?:button|cell|cell-group|dialog|field|form|empty|nav-bar|switch|action-bar|action-bar-button|action-bar-icon)\//.test(id)) return 'ui-forms'
          if (/\/src\/(?:stores\/(?:watchlist|owner-authority|ownerAnalysis)|composables\/useWatchToggle)\.ts$/.test(id)) return 'watch-runtime'
          if (/\/src\/(?:api\/(?:request|client)|stores\/(?:funds|ownerSession)|utils\/(?:format|cache|beijing-day|snapshot-age))\.ts$/.test(id)) return 'api-runtime'
          if (/\/src\/utils\/(?:marketQuotes|source-status|resilience)\.ts$/.test(id)) return 'api-runtime'
          if (/\/src\/utils\/(?:estimate|holdings|presentation)\.ts$/.test(id)) return 'estimates'

          if (id.includes('echarts/lib/chart/bar/') || id.endsWith('/src/components/charts/bar.ts')) return 'echarts-bar'
          if (id.includes('echarts/lib/chart/pie/') || id.endsWith('/src/components/charts/pie.ts')) return 'echarts-pie'
          if (id.includes('node_modules/echarts') || id.includes('node_modules/zrender')) {
            return 'echarts'
          }
        },
      },
    },
  },
  server: {
    port: 5173,
    // 开发时把 /api 代理到本地 FastAPI，绕开跨域
    proxy: {
      '/api': { target: 'http://localhost:8000', changeOrigin: true }
    }
  }
})
