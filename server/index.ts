import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { type Assets, createApp } from './app.ts'
import { VaultStore } from './db.ts'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
}

/** Built files are read once at start, so no request path ever reaches the disk. */
function loadAssets(dir: string): Assets {
  if (!existsSync(dir)) return new Map()
  return new Map(
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => {
        const path = join(f.parentPath, f.name)
        const url = path.slice(dir.length).replaceAll('\\', '/')
        return [url, { body: new Uint8Array(readFileSync(path)), type: TYPES[extname(path)] ?? 'application/octet-stream' }]
      }),
  )
}

const port = Number(process.env.TUMBLER_PORT ?? 4477)
// `npm start -- other.db` opens a different vault file.
const dbPath = resolve(process.argv[2] ?? process.env.TUMBLER_DB ?? join(homedir(), '.tumbler', 'vault.db'))
const store = new VaultStore(dbPath)
const app = createApp({
  store,
  hosts: [`127.0.0.1:${port}`, `localhost:${port}`],
  devOrigins: process.env.npm_lifecycle_event === 'dev:server' ? ['http://localhost:5177'] : [],
  assets: loadAssets(fileURLToPath(new URL('../dist', import.meta.url))),
})

// Loopback only: other machines on the network cannot connect.
serve({ fetch: app.fetch, port, hostname: '127.0.0.1' }, () => {
  console.log(`\n  Tumbler is running at http://127.0.0.1:${port}\n  Vault file: ${dbPath}\n`)
})
