import { fileURLToPath, URL } from 'node:url'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

/**
 * Bundles the read-only `dcopilot` CLI into one self-contained Node ESM file
 * (`dist-cli/dcopilot.mjs`, declared as `bin.dcopilot` in package.json).
 *
 * Why a bundle at all: the CLI shares the app's zod schemas and validation
 * (`src/services/backup/**`), which are TypeScript with `@/` aliases and
 * therefore not runnable by plain `node`. Vite is already a devDependency, so
 * reusing it keeps the dependency list unchanged; zod is inlined so the built
 * file needs no node_modules at runtime.
 */
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string
}

export default defineConfig({
  // The CLI has no JSX/React and no static assets; dropping publicDir keeps
  // the web app's public/ files out of dist-cli.
  plugins: [],
  publicDir: false,
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    ssr: true,
    outDir: 'dist-cli',
    emptyOutDir: true,
    target: 'node22',
    minify: false,
    sourcemap: false,
    rollupOptions: {
      input: fileURLToPath(new URL('./cli/main.ts', import.meta.url)),
      output: {
        format: 'es',
        entryFileNames: 'dcopilot.mjs',
        banner: '#!/usr/bin/env node',
      },
    },
  },
  ssr: {
    // Inline zod (the only third-party import) so the bundle is portable.
    noExternal: true,
  },
})
