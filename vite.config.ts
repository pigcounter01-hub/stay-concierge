import { copyFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv, type Plugin } from 'vite'

function normalizeBasePath(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim()
  if (!trimmed || trimmed === '/') return '/'
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`
}

/**
 * GitHub Pages는 SPA 깊은 링크(/g/:slug 등) 새로고침 시 404.html을 내려준다.
 * index.html 복사본을 404.html로 두면 앱이 그대로 뜨고 라우터가 경로를 해석한다.
 * 루트 배포(Cloudflare 등)에서도 해가 없어 항상 생성한다.
 */
function spaFallback404(): Plugin {
  let outDir = 'dist'
  return {
    name: 'spa-fallback-404',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      const indexHtml = resolve(outDir, 'index.html')
      if (existsSync(indexHtml)) {
        copyFileSync(indexHtml, resolve(outDir, '404.html'))
      }
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  // GitHub Pages 프로젝트 사이트는 /stay-concierge/ 하위 경로에서 서빙된다.
  // 로컬·Cloudflare 등 루트 배포는 VITE_BASE_PATH를 비우면 '/'가 된다.
  const base = normalizeBasePath(env.VITE_BASE_PATH)
  return {
    base,
    plugins: [react(), tailwindcss(), spaFallback404()],
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: 'vendor-supabase', test: /node_modules\/@supabase/ },
              { name: 'vendor-qrcode', test: /node_modules\/qrcode/ },
              { name: 'vendor-react', test: /node_modules\/(react|react-dom|scheduler)/ },
            ],
          },
        },
      },
    },
  }
})
