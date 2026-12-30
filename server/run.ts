import { homedir } from 'node:os'
import { extname, join, resolve } from 'node:path'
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

export const asset = (name: string, body: Uint8Array<ArrayBuffer>) => ({ body, type: TYPES[extname(name)] ?? 'application/octet-stream' })

interface Options {
  assets: Assets
  devOrigins?: string[]
  onReady?: (url: string) => void
  onError?: (error: NodeJS.ErrnoException, port: number) => void
}

/** Opens the vault file and serves it, for `npm start` and Tumbler.exe alike. */
export function run({ assets, devOrigins, onReady, onError }: Options) {
  const port = Number(process.env.TUMBLER_PORT ?? 4477)
  // `npm start -- other.db` opens a different vault file.
  const dbPath = resolve(process.argv[2] ?? process.env.TUMBLER_DB ?? join(homedir(), '.tumbler', 'vault.db'))
  const app = createApp({
    store: new VaultStore(dbPath),
    hosts: [`127.0.0.1:${port}`, `localhost:${port}`],
    devOrigins,
    assets,
  })

  // Loopback only: other machines on the network cannot connect.
  const server = serve({ fetch: app.fetch, port, hostname: '127.0.0.1' }, () => {
    const url = `http://127.0.0.1:${port}`
    console.log(`\n  Tumbler is running at ${url}\n  Vault file: ${dbPath}\n`)
    onReady?.(url)
  })
  if (onError) server.on('error', (error) => onError(error, port))
}
