import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'node:url'
import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string
}

export default defineConfig({
  base: process.env.PAGES_BASE_PATH ?? '/',
  plugins: [
    react(),
    tailwindcss(),
    {
      // CSP meta tag for hosts where response headers cannot be set.
      // Build-only: dev needs inline react-refresh scripts and an HMR socket.
      name: 'csp-meta',
      apply: 'build',
      transformIndexHtml(html) {
        const csp =
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src *; base-uri 'self'; form-action 'self'"
        return html.replace('</head>', `    <meta http-equiv="Content-Security-Policy" content="${csp}" />\n  </head>`)
      },
    },
  ],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  build: {
    rolldownOptions: {
      output: {
        /**
         * Vendor chunks (§6.1): the hash-named "jsx-runtime" blob used to carry
         * React + Dexie + Zod + Router, so any app change invalidated all of it.
         * Splitting by library keeps long-term caching across releases.
         *
         * First-screen budget (pnpm size:check): this is Rolldown code splitting,
         * not Rollup's manualChunks. The old `manualChunks(id) { … return 'vendor' }`
         * was migrated to one group per returned name at the SAME priority, so
         * whichever group ran first also captured its transitive dependencies:
         * `use-sync-external-store` (fallback "vendor") pulled React DOM in, and
         * html-to-image / @dnd-kit (lazy-route only) rode along in the preloaded
         * vendor chunk. Explicit groups + priorities keep React in vendor-react
         * and leave lazy-only libraries to the automatic chunks of their routes.
         */
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 40,
            },
            {
              name: 'vendor-router',
              test: /node_modules[\\/](react-router|react-router-dom|@remix-run)[\\/]/,
              priority: 35,
            },
            {
              name: 'vendor-dexie',
              test: /node_modules[\\/](dexie|dexie-react-hooks)[\\/]/,
              priority: 30,
            },
            {
              name: 'vendor-zod',
              test: /node_modules[\\/]zod[\\/]/,
              priority: 30,
            },
            {
              name: 'vendor-charts',
              test: /node_modules[\\/](recharts|victory-vendor|d3-[^\\/]+)[\\/]/,
              priority: 20,
            },
            {
              // Everything else, except dependencies that only lazy routes or
              // click-triggered imports (PNG export) need: those are left to
              // automatic chunking so they never enter the first-screen preload.
              name: 'vendor',
              test: (id) =>
                id.includes('node_modules') && !/[\\/]node_modules[\\/](html-to-image|@dnd-kit)[\\/]/.test(id),
              priority: 10,
            },
          ],
        },
      },
    },
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{ts,tsx}'],
    // Windows note: one worker per test file (50+) intermittently timed out at
    // worker startup ("Timeout waiting for worker to respond") under load.
    // Capping workers trades a few seconds for a deterministic local gate; CI is
    // unaffected because the cap is far above its core count.
    maxWorkers: 6,
    // §9.2: schemas/db/ai line coverage must not drop below 80% (command 11 gate).
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'json'],
      // §7.5 / v0.3 §8: services are the highest-risk layer (import pipeline,
      // transactions), so they join the coverage gate. Per-glob thresholds keep the
      // original stricter bar where it already holds.
      // src/lib/** is pure logic (no React): counted since 2027-01 so the stated
      // "overall" number is no longer an unlabelled five-layer figure.
      // src/app/hooks/** joined in 2027-01-01 batch B so the data-access hooks are
      // measured too. Components and pages stay out of the gate on purpose (UI layer).
      // Thresholds leave at most a 2-point margin below the measured numbers
      // (floor(measured) - 1): branches 85.93, lib lines 94.68, services lines
      // 91.8, hooks lines 71.22 — see README "测试" for the live figures.
      include: [
        'src/schemas/**',
        'src/lib/**',
        'src/db/**',
        'src/ai/**',
        'src/services/**',
        'src/plugins/**',
        'src/app/hooks/**',
      ],
      thresholds: {
        lines: 70,
        branches: 83,
        'src/schemas/**': { lines: 80 },
        'src/db/**': { lines: 80 },
        'src/ai/**': { lines: 80 },
        'src/plugins/**': { lines: 80 },
        'src/lib/**': { lines: 93 },
        'src/services/**': { lines: 91 },
        'src/app/hooks/**': { lines: 70 },
      },
    },
  },
})
