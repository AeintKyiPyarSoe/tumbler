import type { Argon2 } from './argon2.ts'
import workerUrl from './argon2.worker.ts?worker&url'
import type { Bytes } from './bytes.ts'

// The page's CSP enforces Trusted Types. This policy approves one script: ours.
const factory = (globalThis as { trustedTypes?: { createPolicy(name: string, rules: object): { createScriptURL(url: string): string } } }).trustedTypes
const policy = factory?.createPolicy('tumbler', {
  createScriptURL: (url: string) => {
    if (url !== workerUrl) throw new TypeError('Unexpected script URL')
    return url
  },
})

/**
 * One worker per derivation, then thrown away. The page stays responsive, and
 * the 64 MiB of password-derived memory is released with the worker.
 */
export const argon2InWorker: Argon2 = (password, params) =>
  new Promise((resolve, reject) => {
    const worker = new Worker(policy?.createScriptURL(workerUrl) ?? workerUrl, { type: 'module' })
    const finish = (settle: () => void) => {
      worker.terminate()
      settle()
    }
    worker.onmessage = (e: MessageEvent<{ key?: Bytes; error?: string }>) =>
      finish(() => (e.data.key ? resolve(e.data.key) : reject(new Error(e.data.error))))
    worker.onerror = () => finish(() => reject(new Error('The Argon2id worker could not start.')))
    worker.postMessage({ password, params }, [password.buffer])
  })
