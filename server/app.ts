import { type Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { z } from 'zod'
import { CommitBody, CreateBody, type ErrorCode, MAX_REQUEST_BYTES, RekeyBody, type Snapshot, type Status, UnlockBody, type UnlockReply } from '../shared/protocol.ts'
import { makeVerifier, Sessions, Throttle, verify } from './auth.ts'
import { VaultFullError, type VaultStore } from './db.ts'

export type Assets = Map<string, { body: Uint8Array<ArrayBuffer>; type: string }>

interface Options {
  store: VaultStore
  /** Hosts this server answers to. Anything else may be a DNS-rebinding attempt. */
  hosts: string[]
  /** Extra origins allowed to call the API, for the dev server only. */
  devOrigins?: string[]
  assets?: Assets
}

const CSP = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'", // Argon2id is WebAssembly
  "worker-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "require-trusted-types-for 'script'",
  'trusted-types tumbler',
].join('; ')

const fail = (c: Context, status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 500, code: ErrorCode, extra = {}) =>
  c.json({ error: code, ...extra }, status)

export function createApp({ store, hosts, devOrigins = [], assets = new Map() }: Options) {
  const sessions = new Sessions()
  const throttle = new Throttle()
  const origins = new Set([...hosts.map((h) => `http://${h}`), ...devOrigins])
  const app = new Hono()

  app.onError((error, c) => {
    if (error instanceof VaultFullError) return fail(c, 413, 'vault_full')
    console.error(error)
    return fail(c, 500, 'server_error')
  })

  // First, so that refusals carry these headers too.
  app.use(async (c, next) => {
    await next()
    c.header('Content-Security-Policy', CSP)
    c.header('X-Content-Type-Options', 'nosniff')
    c.header('Referrer-Policy', 'no-referrer')
    c.header('Cross-Origin-Opener-Policy', 'same-origin')
    c.header('Cross-Origin-Resource-Policy', 'same-origin')
    c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    c.header('Cache-Control', 'no-store')
  })
  app.use(async (c, next) => {
    if (!hosts.includes(c.req.header('host') ?? '')) return fail(c, 403, 'forbidden')
    const origin = c.req.header('origin')
    if (origin && !origins.has(origin)) return fail(c, 403, 'forbidden')
    await next()
  })
  app.use('/api/*', bodyLimit({ maxSize: MAX_REQUEST_BYTES, onError: (c) => fail(c, 413, 'vault_full') }))

  // A JSON content type cannot be sent cross-site without a CORS preflight,
  // which this server never grants.
  const read = async <T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T> | undefined> => {
    if (!c.req.header('content-type')?.startsWith('application/json')) return undefined
    return schema.safeParse(await c.req.json().catch(() => undefined)).data
  }
  const token = (c: Context) => c.req.header('authorization')?.replace(/^Bearer /, '') ?? ''
  const signedIn = (c: Context) => sessions.touch(token(c))
  const consistent = (s: Snapshot, rev = s.rev) => s.rev === rev && s.items.every((i) => i.rev <= rev)

  app.get('/api/status', (c) => {
    const info = store.info()
    return c.json<Status>(info ? { exists: true, vaultId: info.vaultId, kdf: info.kdf } : { exists: false })
  })

  app.post('/api/create', async (c) => {
    const body = await read(c, CreateBody)
    if (!body || !consistent(body.snapshot)) return fail(c, 400, 'bad_request')
    if (!store.create(body.snapshot, makeVerifier(body.authKey))) return fail(c, 409, 'already_exists')
    return c.json({ token: sessions.start() })
  })

  app.post('/api/unlock', async (c) => {
    const body = await read(c, UnlockBody)
    if (!body) return fail(c, 400, 'bad_request')
    const info = store.info()
    if (!info) return fail(c, 404, 'not_found')
    const wait = throttle.wait()
    if (wait) return fail(c, 429, 'too_many_attempts', { retryAfter: wait })
    if (!verify(body.authKey, info.verifier)) {
      throttle.fail()
      return fail(c, 401, 'wrong_password')
    }
    throttle.reset()
    return c.json<UnlockReply>({ token: sessions.start(), snapshot: store.snapshot() })
  })

  app.get('/api/snapshot', (c) => (signedIn(c) ? c.json(store.snapshot()) : fail(c, 401, 'locked')))

  /** The database file exactly as a thief would copy it. */
  app.get('/api/raw', (c) => {
    if (!signedIn(c)) return fail(c, 401, 'locked')
    return c.body(new Uint8Array(store.rawFile()), 200, {
      'Content-Type': 'application/octet-stream',
      'X-Vault-Path': encodeURIComponent(store.path),
    })
  })

  app.post('/api/commit', async (c) => {
    if (!signedIn(c)) return fail(c, 401, 'locked')
    const body = await read(c, CommitBody)
    if (!body || body.upserts.some((i) => i.rev !== body.baseRev + 1)) return fail(c, 400, 'bad_request')
    return store.commit(body) ? c.json({ ok: true }) : fail(c, 409, 'conflict')
  })

  app.post('/api/rekey', async (c) => {
    if (!signedIn(c)) return fail(c, 401, 'locked')
    const body = await read(c, RekeyBody)
    if (!body || !consistent(body.snapshot, body.baseRev + 1)) return fail(c, 400, 'bad_request')
    const wait = throttle.wait()
    if (wait) return fail(c, 429, 'too_many_attempts', { retryAfter: wait })
    if (!verify(body.currentAuthKey, store.info()!.verifier)) {
      throttle.fail()
      return fail(c, 401, 'wrong_password')
    }
    throttle.reset()
    if (!store.rekey(body.baseRev, body.snapshot, makeVerifier(body.authKey))) return fail(c, 409, 'conflict')
    sessions.endAll()
    return c.json({ token: sessions.start() })
  })

  /** Sent while the page is unlocked. The page itself decides when idle means locked. */
  app.post('/api/keep-alive', (c) => (signedIn(c) ? c.json({ ok: true }) : fail(c, 401, 'locked')))

  app.post('/api/lock', (c) => {
    sessions.end(token(c))
    return c.json({ ok: true })
  })

  app.get('*', (c) => {
    const asset = assets.get(c.req.path === '/' ? '/index.html' : c.req.path)
    return asset ? c.body(asset.body, 200, { 'Content-Type': asset.type }) : fail(c, 404, 'not_found')
  })

  return app
}
