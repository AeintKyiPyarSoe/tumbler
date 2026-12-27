import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { argon2id } from 'hash-wasm'
import { onTestFinished } from 'vitest'
import { createApp } from '../server/app.ts'
import { VaultStore } from '../server/db.ts'
import type { Argon2 } from '../src/crypto/argon2.ts'
import { fromBase64 } from '../src/crypto/bytes.ts'
import { Api } from '../src/vault/api.ts'
import type { EntryFields } from '../src/vault/entry.ts'

export const HOST = '127.0.0.1:4477'
export const MASTER = 'velvet-anchor-ninety-comet-Raft'

/** Real Argon2id at a token cost, for tests that are not about the KDF itself. */
export const quickArgon2: Argon2 = async (password, p) =>
  (await argon2id({
    password, salt: fromBase64(p.salt), memorySize: 64, iterations: 1, parallelism: 1, hashLength: 32, outputType: 'binary',
  })) as Awaited<ReturnType<Argon2>>

export const login = (title: string, password: string, more: Partial<EntryFields> = {}): EntryFields => ({
  title, password, username: `${title.toLowerCase()}-user@example.com`, url: `https://${title.toLowerCase()}.example`, notes: '', ...more,
})

/** A real server and database file, with every request body recorded. */
export function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'tumbler-test-'))
  const path = join(dir, 'vault.db')
  const store = new VaultStore(path)
  const app = createApp({ store, hosts: [HOST] })
  onTestFinished(() => {
    store.close()
    rmSync(dir, { recursive: true })
  })

  const sent: string[] = []
  const request = (url: string, init: RequestInit = {}) =>
    app.request(`http://${HOST}${url}`, { ...init, headers: { host: HOST, ...(init.headers as Record<string, string>) } })
  const newApi = () =>
    new Api(async (url, init) => {
      sent.push(`${url} ${JSON.stringify(init?.headers)} ${init?.body ?? ''}`)
      return request(String(url), init)
    })

  /** Edits the database behind the server's back, as malware or a thief could. */
  const tamper = <T>(work: (db: DatabaseSync) => T): T => {
    const db = new DatabaseSync(path)
    try {
      return work(db)
    } finally {
      db.close()
    }
  }
  return { store, sent, request, newApi, tamper }
}
