import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  worker: { format: 'es' },
  // Fonts stay separate files, so the CSP never has to allow data: URLs.
  build: { assetsInlineLimit: 0, chunkSizeWarningLimit: 1800 },
  server: { port: 5177, proxy: { '/api': { target: 'http://127.0.0.1:4477', changeOrigin: true } } },
  test: {
    environment: 'node',
    testTimeout: 30_000,
    alias: { 'vitest-environment-page': fileURLToPath(new URL('tests/page.ts', import.meta.url)) },
  },
})
