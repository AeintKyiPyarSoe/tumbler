import type { Sealed } from '../../shared/protocol.ts'
import { type Bytes, fromBase64, randomBytes, toBase64, utf8 } from './bytes.ts'

/**
 * Where a ciphertext belongs: its purpose, vault, entry and revision. It is
 * authenticated but not stored, so a ciphertext moved elsewhere will not open.
 */
export type Context = (string | number)[]

const params = (nonce: Bytes, context: Context) => ({
  name: 'AES-GCM',
  iv: nonce,
  additionalData: utf8(JSON.stringify(['tumbler/v1', ...context])),
  tagLength: 128,
})

export async function seal(key: CryptoKey, plaintext: Bytes, context: Context): Promise<Sealed> {
  const nonce = randomBytes(12)
  const ct = await crypto.subtle.encrypt(params(nonce, context), key, plaintext)
  return { nonce: toBase64(nonce), ct: toBase64(new Uint8Array(ct)) }
}

/** Throws if the key, the context or a single bit of the ciphertext is wrong. */
export async function open(key: CryptoKey, sealed: Sealed, context: Context): Promise<Bytes> {
  const plain = await crypto.subtle.decrypt(params(fromBase64(sealed.nonce), context), key, fromBase64(sealed.ct))
  return new Uint8Array(plain)
}

const BLOCK = 256

/** Pads JSON to a multiple of 256 bytes, so ciphertext size does not reveal password length. */
export async function sealJson(key: CryptoKey, value: unknown, context: Context): Promise<Sealed> {
  const body = utf8(JSON.stringify(value))
  const padded = new Uint8Array(Math.ceil((body.length + 4) / BLOCK) * BLOCK)
  new DataView(padded.buffer).setUint32(0, body.length)
  padded.set(body, 4)
  const sealed = await seal(key, padded, context)
  padded.fill(0)
  return sealed
}

export async function openJson(key: CryptoKey, sealed: Sealed, context: Context): Promise<unknown> {
  const padded = await open(key, sealed, context)
  const length = new DataView(padded.buffer).getUint32(0)
  return JSON.parse(new TextDecoder().decode(padded.subarray(4, 4 + length)))
}
