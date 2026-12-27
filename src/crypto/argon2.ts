import { argon2id } from 'hash-wasm'
import type { KdfParams } from '../../shared/protocol.ts'
import { type Bytes, fromBase64 } from './bytes.ts'

export type Argon2 = (password: Bytes, params: KdfParams) => Promise<Bytes>

/** Runs on the calling thread. The browser goes through the worker instead. */
export const argon2: Argon2 = async (password, p) =>
  (await argon2id({
    password,
    salt: fromBase64(p.salt),
    memorySize: p.memoryKiB,
    iterations: p.iterations,
    parallelism: p.parallelism,
    hashLength: 32,
    outputType: 'binary',
  })) as Bytes
