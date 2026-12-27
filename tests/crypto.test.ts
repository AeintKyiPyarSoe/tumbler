import { createDecipheriv, hkdfSync } from 'node:crypto'
import { expect, test } from 'vitest'
import { KDF_COST, KdfParams } from '../shared/protocol.ts'
import { argon2 } from '../src/crypto/argon2.ts'
import { fromBase64, toBase64, utf8 } from '../src/crypto/bytes.ts'
import { deriveKeys, newKdfParams } from '../src/crypto/keys.ts'
import { openJson, sealJson } from '../src/crypto/seal.ts'
import { Vault } from '../src/vault/vault.ts'
import { login, MASTER, quickArgon2, setup } from './harness.ts'

test('Argon2id matches the reference implementation’s published vector', async () => {
  const key = await argon2(utf8('password'), {
    alg: 'argon2id', memoryKiB: 65_536, iterations: 2, parallelism: 1, salt: btoa('somesalt'),
  })
  expect(Buffer.from(key).toString('hex')).toBe('09316115d5cf24ed5a15a31a3ba326e5cf32edc24702987c02b6566f61913cf7')
})

test('new vaults use the RFC 9106 cost and a fresh salt', () => {
  const [a, b] = [newKdfParams(), newKdfParams()]
  expect(a).toMatchObject({ memoryKiB: 65_536, iterations: 3, parallelism: 4 })
  expect(a.salt).not.toBe(b.salt)
})

test.each([
  ['less memory', { memoryKiB: 8 }],
  ['one pass', { iterations: 1 }],
  ['another algorithm', { alg: 'pbkdf2' }],
  ['a short salt', { salt: btoa('short') }],
])('refuses weakened key settings: %s', (_, change) => {
  expect(KdfParams.safeParse({ ...newKdfParams(), ...KDF_COST, ...change }).success).toBe(false)
})

test('an accented password gives the same keys however it is composed', async () => {
  const kdf = newKdfParams()
  const [a, b] = await Promise.all(['caf\u00e9', 'cafe\u0301'].map((p) => deriveKeys(p, kdf, quickArgon2)))
  expect(a!.authKey).toBe(b!.authKey)
})

test('keys cannot be exported from the browser’s key store', async () => {
  const { kek } = await deriveKeys(MASTER, newKdfParams(), quickArgon2)
  await expect(crypto.subtle.exportKey('raw', kek)).rejects.toThrow()
})

test('sealed data opens only with the right key, in the right place, unmodified', async () => {
  const { kek: key } = await deriveKeys('one', newKdfParams(), quickArgon2)
  const { kek: other } = await deriveKeys('two', newKdfParams(), quickArgon2)
  const sealed = await sealJson(key, { secret: 1 }, ['item', 'a', 1])
  expect(await openJson(key, sealed, ['item', 'a', 1])).toEqual({ secret: 1 })
  await expect(openJson(other, sealed, ['item', 'a', 1])).rejects.toThrow()
  await expect(openJson(key, sealed, ['item', 'b', 1])).rejects.toThrow()
  await expect(openJson(key, sealed, ['item', 'a', 2])).rejects.toThrow()

  const bytes = fromBase64(sealed.ct)
  for (const at of [0, bytes.length >> 1, bytes.length - 1]) {
    const flipped = bytes.slice()
    flipped[at]! ^= 1
    await expect(openJson(key, { ...sealed, ct: toBase64(flipped) }, ['item', 'a', 1])).rejects.toThrow()
  }
})

test('sealing twice never repeats a nonce or a ciphertext, and size hides length', async () => {
  const { kek: key } = await deriveKeys('one', newKdfParams(), quickArgon2)
  const many = await Promise.all(Array.from({ length: 500 }, () => sealJson(key, 'same', ['x'])))
  expect(new Set(many.map((s) => s.nonce)).size).toBe(500)
  expect(new Set(many.map((s) => s.ct)).size).toBe(500)
  const long = await sealJson(key, 'a much longer password than the other one', ['x'])
  expect(long.ct.length).toBe(many[0]!.ct.length)
})

test('a second implementation, node:crypto, can open the vault from the documented format', async () => {
  const { newApi, store } = setup()
  const vault = await Vault.create(MASTER, newApi(), argon2)
  await vault.add(login('Bank', 'S3cret-bank'))
  const { header, items } = store.snapshot()

  const openWith = (key: Uint8Array, sealed: { nonce: string; ct: string }, context: unknown[]) => {
    const ct = Buffer.from(sealed.ct, 'base64')
    const gcm = createDecipheriv('aes-256-gcm', key, Buffer.from(sealed.nonce, 'base64'))
    gcm.setAAD(Buffer.from(JSON.stringify(['tumbler/v1', ...context])))
    gcm.setAuthTag(ct.subarray(-16))
    return Buffer.concat([gcm.update(ct.subarray(0, -16)), gcm.final()])
  }
  const k = header.kdf
  const root = await argon2(utf8(MASTER), k)
  const kek = new Uint8Array(hkdfSync('sha256', root, '', 'tumbler/v1/kek', 32))
  const vaultKey = openWith(kek, header.wrappedKey, [
    'wrapped-key', header.vaultId, 'argon2id', k.memoryKiB, k.iterations, k.parallelism, k.salt,
  ])
  const [item] = items
  const plain = openWith(vaultKey, item!, ['item', header.vaultId, item!.id, item!.rev])
  expect(JSON.parse(plain.subarray(4, 4 + plain.readUInt32BE(0)).toString()).password).toBe('S3cret-bank')
})
