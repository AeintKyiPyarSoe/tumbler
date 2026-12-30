import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Assets } from './app.ts'
import { asset, run } from './run.ts'

/** Built files are read once at start, so no request path ever reaches the disk. */
function loadAssets(dir: string): Assets {
  if (!existsSync(dir)) return new Map()
  return new Map(
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => {
        const path = join(f.parentPath, f.name)
        const url = path.slice(dir.length).replaceAll('\\', '/')
        return [url, asset(path, new Uint8Array(readFileSync(path)))]
      }),
  )
}

run({
  assets: loadAssets(fileURLToPath(new URL('../dist', import.meta.url))),
  devOrigins: process.env.npm_lifecycle_event === 'dev:server' ? ['http://localhost:5177'] : [],
})
