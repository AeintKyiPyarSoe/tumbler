import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest()

/**
 * The auth key is 256 bits of HKDF output, so one SHA-256 is enough here: the
 * expensive step (Argon2id) already happened in the browser. A thief holding
 * the verifier cannot turn it back into the auth key needed to sign in.
 */
export const makeVerifier = (authKey: string) => sha256(Buffer.from(authKey, 'base64'))

export const verify = (authKey: string, verifier: Uint8Array) => timingSafeEqual(makeVerifier(authKey), verifier)

// Longer than the page's longest idle lock, so the page always locks first.
const IDLE_MS = 20 * 60_000

/** Session tokens live in memory only, and only as hashes. */
export class Sessions {
  readonly #expiry = new Map<string, number>()

  start(now = Date.now()): string {
    for (const [id, expires] of this.#expiry) if (expires <= now) this.#expiry.delete(id)
    const token = randomBytes(32).toString('base64url')
    this.#expiry.set(sha256(token).toString('hex'), now + IDLE_MS)
    return token
  }

  touch(token: string, now = Date.now()): boolean {
    const id = sha256(token).toString('hex')
    if ((this.#expiry.get(id) ?? 0) <= now) return false
    this.#expiry.set(id, now + IDLE_MS)
    return true
  }

  end(token: string) {
    this.#expiry.delete(sha256(token).toString('hex'))
  }

  endAll() {
    this.#expiry.clear()
  }
}

/** Five free tries, then a wait that doubles from 1 second up to a minute. */
export class Throttle {
  #failures = 0
  #openAt = 0

  /** Seconds left to wait, or 0. */
  wait(now = Date.now()): number {
    return Math.max(0, Math.ceil((this.#openAt - now) / 1000))
  }

  fail(now = Date.now()) {
    this.#failures++
    if (this.#failures >= 5) this.#openAt = now + Math.min(60, 2 ** (this.#failures - 5)) * 1000
  }

  reset() {
    this.#failures = 0
    this.#openAt = 0
  }
}
