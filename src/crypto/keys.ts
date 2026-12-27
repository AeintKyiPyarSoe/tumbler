import { KDF_COST, type KdfParams, type Sealed, type VaultHeader } from '../../shared/protocol.ts'
import type { Argon2 } from './argon2.ts'
import { type Bytes, randomBytes, toBase64, utf8 } from './bytes.ts'
import { open, seal } from './seal.ts'

//  master password ──Argon2id──▶ root ──HKDF "kek"───▶ key-encryption key ──unwraps──▶ vault key ──▶ entries
//                                     └─HKDF "auth"──▶ auth key ──▶ server, which stores only its SHA-256
//
// The two HKDF outputs are independent, so what the server receives says
// nothing about the key that opens the vault.

export const newKdfParams = (): KdfParams => ({ alg: 'argon2id', ...KDF_COST, salt: toBase64(randomBytes(16)) })

export interface DerivedKeys {
  kek: CryptoKey
  authKey: string
}

export async function deriveKeys(password: string, kdf: KdfParams, argon2: Argon2): Promise<DerivedKeys> {
  // NFKC, so the same password typed on another keyboard or OS gives the same bytes.
  const root = await argon2(utf8(password.normalize('NFKC')), kdf)
  const base = await crypto.subtle.importKey('raw', root, 'HKDF', false, ['deriveKey', 'deriveBits'])
  root.fill(0)
  const hkdf = (info: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: utf8(info) })
  const [kek, auth] = await Promise.all([
    crypto.subtle.deriveKey(hkdf('tumbler/v1/kek'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
    crypto.subtle.deriveBits(hkdf('tumbler/v1/auth'), base, 256),
  ])
  return { kek, authKey: toBase64(new Uint8Array(auth)) }
}

const importVaultKey = (raw: Bytes) =>
  crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])

// Every public header field is authenticated along with the wrapped key.
const headerContext = (vaultId: string, k: KdfParams) =>
  ['wrapped-key', vaultId, k.alg, k.memoryKiB, k.iterations, k.parallelism, k.salt]

/** Makes a random vault key and wraps it. The raw bytes never leave this function. */
export async function createVaultKey(kek: CryptoKey, vaultId: string, kdf: KdfParams) {
  const raw = randomBytes(32)
  const wrappedKey: Sealed = await seal(kek, raw, headerContext(vaultId, kdf))
  const vaultKey = await importVaultKey(raw)
  raw.fill(0)
  const header: VaultHeader = { format: 1, vaultId, kdf, wrappedKey }
  return { vaultKey, header }
}

export async function unwrapVaultKey(kek: CryptoKey, header: VaultHeader): Promise<CryptoKey> {
  const raw = await open(kek, header.wrappedKey, headerContext(header.vaultId, header.kdf))
  const vaultKey = await importVaultKey(raw)
  raw.fill(0)
  return vaultKey
}
