/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import type { Plugin } from 'vite'

/** Writes sw.js into the build with the list of the app's own files, so the site opens without a connection. */
function serviceWorker(): Plugin {
  return {
    name: 'shelfwise-service-worker',
    apply: 'build',
    generateBundle(_, bundle) {
      const shell = Object.keys(bundle).filter((f) => /\.(js|css)$/.test(f)).sort()
      shell.push('manifest.webmanifest', 'favicon.svg', 'icon-192.png')
      const version = createHash('sha256').update(shell.join('|')).digest('hex').slice(0, 12)
      const source = readFileSync(new URL('./pwa/sw.js', import.meta.url), 'utf8')
        .replace('__VERSION__', version)
        .replace('__SHELL__', JSON.stringify(shell))
      this.emitFile({ type: 'asset', fileName: 'sw.js', source })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), serviceWorker()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:8080',
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
})
