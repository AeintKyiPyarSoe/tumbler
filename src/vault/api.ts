import type { CommitBody, ErrorCode, RekeyBody, Snapshot, Status, UnlockReply } from '../../shared/protocol.ts'

export class ApiError extends Error {
  constructor(readonly code: ErrorCode | 'offline', readonly retryAfter = 0) {
    super(code)
  }
}

/**
 * Talks to the local server. The session token is held in this object and not
 * in a cookie, so other sites cannot ride on it and a reload always locks.
 */
export class Api {
  #token = ''
  readonly #fetch: typeof fetch

  constructor(fetcher: typeof fetch = (...args) => fetch(...args)) {
    this.#fetch = fetcher
  }

  async #call(path: string, body?: unknown, init: RequestInit = {}): Promise<Response> {
    const response = await this.#fetch(`/api/${path}`, {
      ...init,
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(this.#token && { Authorization: `Bearer ${this.#token}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).catch(() => {
      throw new ApiError('offline')
    })
    if (!response.ok) {
      const reply = await response.json().catch(() => ({}))
      throw new ApiError(reply.error ?? 'server_error', reply.retryAfter)
    }
    return response
  }

  async status(): Promise<Status> {
    return (await this.#call('status')).json()
  }
  async create(authKey: string, snapshot: Snapshot) {
    this.#token = (await (await this.#call('create', { authKey, snapshot })).json()).token
  }
  async unlock(authKey: string): Promise<unknown> {
    const reply: UnlockReply = await (await this.#call('unlock', { authKey })).json()
    this.#token = reply.token
    return reply.snapshot
  }
  async snapshot(): Promise<unknown> {
    return (await this.#call('snapshot')).json()
  }
  async commit(body: CommitBody) {
    await this.#call('commit', body)
  }
  async rekey(body: RekeyBody) {
    this.#token = (await (await this.#call('rekey', body)).json()).token
  }
  async raw(): Promise<{ path: string; bytes: Uint8Array }> {
    const response = await this.#call('raw')
    return {
      path: decodeURIComponent(response.headers.get('X-Vault-Path') ?? ''),
      bytes: new Uint8Array(await response.arrayBuffer()),
    }
  }
  async keepAlive() {
    await this.#call('keep-alive', {})
  }
  async lock() {
    await this.#call('lock', {}, { keepalive: true })
    this.#token = ''
  }
}
