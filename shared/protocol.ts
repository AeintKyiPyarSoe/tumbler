// The complete vocabulary shared by the browser and the server.
// Everything here is either public (KDF parameters) or ciphertext.
import { z } from 'zod'

// Zod's JIT needs eval, which the page's CSP forbids.
z.config({ jitless: true })

/** What one vault may hold, so that everything saved can also be opened, backed up and restored. */
export const MAX_ITEMS = 20_000
export const MAX_ITEM_BYTES = 64 * 1024 * 1024
/** Room for a full vault as base64 inside JSON. */
export const MAX_REQUEST_BYTES = 96 * 1024 * 1024

const base64 = z.string().regex(/^[A-Za-z0-9+/]*={0,2}$/)
const bytes16 = base64.length(24)
const bytes32 = base64.length(44)

/**
 * RFC 9106's second recommended Argon2id setting is also the *minimum* accepted.
 * Without a floor, whoever can edit the database could lower the cost and wait
 * for the next unlock to hand them a cheaply guessable value.
 */
export const KDF_COST = { memoryKiB: 65_536, iterations: 3, parallelism: 4 } as const

export const KdfParams = z.strictObject({
  alg: z.literal('argon2id'),
  memoryKiB: z.int().min(KDF_COST.memoryKiB).max(1_048_576),
  iterations: z.int().min(KDF_COST.iterations).max(20),
  parallelism: z.int().min(1).max(16),
  salt: bytes16,
})
export type KdfParams = z.infer<typeof KdfParams>

/** AES-256-GCM output: a 96-bit nonce, and ciphertext with its 128-bit tag. */
export const Sealed = z.strictObject({ nonce: base64.length(16), ct: base64.min(24).max(1_500_000) })
export type Sealed = z.infer<typeof Sealed>

export const VaultHeader = z.strictObject({
  format: z.literal(1),
  vaultId: z.uuid(),
  kdf: KdfParams,
  wrappedKey: Sealed,
})
export type VaultHeader = z.infer<typeof VaultHeader>

const Rev = z.int().min(1)

export const SealedItem = Sealed.extend({ id: z.uuid(), rev: Rev })
export type SealedItem = z.infer<typeof SealedItem>

export const Snapshot = z.strictObject({
  header: VaultHeader,
  rev: Rev,
  manifest: Sealed,
  items: z.array(SealedItem).max(MAX_ITEMS),
})
export type Snapshot = z.infer<typeof Snapshot>

export const AuthKey = bytes32

export const CreateBody = z.strictObject({ authKey: AuthKey, snapshot: Snapshot })
export const UnlockBody = z.strictObject({ authKey: AuthKey })
export const CommitBody = z.strictObject({
  baseRev: Rev,
  upserts: z.array(SealedItem).max(MAX_ITEMS),
  deletes: z.array(z.uuid()).max(MAX_ITEMS),
  manifest: Sealed,
})
export type CommitBody = z.infer<typeof CommitBody>
export const RekeyBody = z.strictObject({
  baseRev: Rev,
  currentAuthKey: AuthKey,
  authKey: AuthKey,
  snapshot: Snapshot,
})
export type RekeyBody = z.infer<typeof RekeyBody>

export type Status = { exists: false } | { exists: true; vaultId: string; kdf: KdfParams }
export type UnlockReply = { token: string; snapshot: Snapshot }
export type ErrorCode =
  | 'bad_request' | 'forbidden' | 'not_found' | 'wrong_password' | 'locked'
  | 'too_many_attempts' | 'vault_full' | 'conflict' | 'already_exists' | 'server_error'
