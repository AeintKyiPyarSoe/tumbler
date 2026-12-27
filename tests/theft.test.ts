// An attacker holds the database file, or can change it.
import { expect, test } from 'vitest'
import { containsBytes, findReadable } from '../src/lib/scan.ts'
import { IntegrityError, Vault, WrongPasswordError } from '../src/vault/vault.ts'
import { deriveKeys } from '../src/crypto/keys.ts'
import { login, MASTER, quickArgon2, setup } from './harness.ts'

async function vaultWithTwo() {
  const env = setup()
  const vault = await Vault.create(MASTER, env.newApi(), quickArgon2)
  const [bank, mail] = await vault.add(login('Bank', 'S3cret-bank'), login('Mail', 'S3cret-mail', { notes: 'recovery 9911' }))
  return { ...env, vault, bank: bank!, mail: mail!, reopen: () => Vault.unlock(MASTER, env.newApi(), quickArgon2) }
}

test('the stolen file holds no readable title, username, address, note, password or master password', async () => {
  const { store, bank, mail } = await vaultWithTwo()
  const { authKey } = await deriveKeys(MASTER, store.info()!.kdf, quickArgon2)
  const file = store.rawFile()
  const secrets = [MASTER, ...[bank, mail].flatMap((e) => [e.title, e.username, e.password, e.url, e.notes])].filter(Boolean)
  expect(secrets.length).toBeGreaterThan(8)
  expect(findReadable(file, secrets)).toEqual([])
  expect(containsBytes(file, Buffer.from(authKey, 'base64'))).toBe(false)
  // The scan itself works: it does find what is meant to be public.
  expect(findReadable(file, ['argon2id'])).toEqual(['argon2id'])
})

test('nothing sent to the server reveals a secret', async () => {
  const { sent, vault, bank } = await vaultWithTwo()
  await vault.update(bank.id, login('Bank', 'n3w-bank-password'))
  await vault.changePassword(MASTER, 'another-long-master-password')
  const wire = sent.join('\n')
  expect(sent.length).toBeGreaterThan(3)
  for (const secret of [MASTER, 'another-long-master-password', 'S3cret-bank', 'n3w-bank-password', 'Bank', 'example.com', 'recovery'])
    expect(wire).not.toContain(secret)
})

test('the stored verifier cannot be used to sign in', async () => {
  const { store, request } = await vaultWithTwo()
  const stolen = Buffer.from(store.info()!.verifier).toString('base64')
  const response = await request('/api/unlock', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ authKey: stolen }),
  })
  expect(response.status).toBe(401)
})

test('a wrong master password opens nothing', async () => {
  const { newApi } = await vaultWithTwo()
  await expect(Vault.unlock(`${MASTER}!`, newApi(), quickArgon2)).rejects.toThrow(WrongPasswordError)
})

test('one flipped bit in an entry is caught, and the other entries still open', async () => {
  const { tamper, bank, mail, reopen } = await vaultWithTwo()
  tamper((db) => {
    const { ct } = db.prepare('SELECT ct FROM items WHERE id = ?').get(bank.id) as { ct: Uint8Array }
    ct[10]! ^= 1
    db.prepare('UPDATE items SET ct = ? WHERE id = ?').run(ct, bank.id)
  })
  const vault = await reopen()
  expect(vault.damage).toEqual([{ id: bank.id, kind: 'altered' }])
  expect(vault.entries.map((e) => e.id)).toEqual([mail.id])
})

test('swapping two entries is caught', async () => {
  const { tamper, bank, mail, reopen } = await vaultWithTwo()
  tamper((db) => {
    db.prepare('UPDATE items SET id = ? WHERE id = ?').run('00000000-0000-4000-8000-000000000000', bank.id)
    db.prepare('UPDATE items SET id = ? WHERE id = ?').run(bank.id, mail.id)
    db.prepare('UPDATE items SET id = ? WHERE id = ?').run(mail.id, '00000000-0000-4000-8000-000000000000')
  })
  expect((await reopen()).damage.map((d) => d.kind)).toEqual(['altered', 'altered'])
})

test('putting back an old version of an entry is caught', async () => {
  const { tamper, vault, bank, reopen } = await vaultWithTwo()
  const old = tamper((db) => db.prepare('SELECT * FROM items WHERE id = ?').get(bank.id)) as Record<string, string>
  await vault.update(bank.id, login('Bank', 'changed-after-a-breach'))
  tamper((db) => db.prepare('INSERT OR REPLACE INTO items VALUES (?, ?, ?, ?)').run(old.id!, old.rev!, old.nonce!, old.ct!))
  expect((await reopen()).damage).toEqual([{ id: bank.id, kind: 'altered' }])
})

test('deleted and added rows are caught, and can be cleared', async () => {
  const { tamper, bank, mail, reopen } = await vaultWithTwo()
  const stranger = '11111111-1111-4111-8111-111111111111'
  tamper((db) => {
    db.prepare('INSERT INTO items SELECT ?, rev, nonce, ct FROM items WHERE id = ?').run(stranger, bank.id)
    db.prepare('DELETE FROM items WHERE id = ?').run(bank.id)
  })
  const vault = await reopen()
  expect(vault.damage).toEqual(expect.arrayContaining([
    { id: stranger, kind: 'unexpected' }, { id: bank.id, kind: 'missing' },
  ]))
  await expect(vault.changePassword(MASTER, 'another-long-master-password')).rejects.toThrow(IntegrityError)
  await vault.discardDamage()
  const clean = await reopen()
  expect(clean.damage).toEqual([])
  expect(clean.entries.map((e) => e.id)).toEqual([mail.id])
})

test('a lowered Argon2id cost is refused before the password is used', async () => {
  const { tamper, newApi, sent, store } = await vaultWithTwo()
  tamper((db) => db.prepare('UPDATE vault SET kdf = ?').run(JSON.stringify({ ...store.info()!.kdf, memoryKiB: 8, iterations: 1 })))
  sent.length = 0
  let derived = false
  const spy: typeof quickArgon2 = (...args) => ((derived = true), quickArgon2(...args))
  await expect(Vault.unlock(MASTER, newApi(), spy)).rejects.toThrow(IntegrityError)
  expect(derived).toBe(false)
  expect(sent).toHaveLength(1) // only the status request
})

test('an altered manifest or wrapped key stops the vault from opening', async () => {
  const { tamper, reopen } = await vaultWithTwo()
  tamper((db) => db.exec('UPDATE vault SET rev = rev + 1'))
  await expect(reopen()).rejects.toThrow(/table of contents/)
  tamper((db) => db.exec('UPDATE vault SET rev = rev - 1, wrapped_ct = manifest_ct'))
  await expect(reopen()).rejects.toThrow(/stored key/)
})

test('changing the master password replaces every key and leaves no old ciphertext in the file', async () => {
  const { store, vault, newApi, reopen } = await vaultWithTwo()
  const before = store.snapshot()
  const next = 'another-long-master-password'
  await expect(vault.changePassword('not the password', next)).rejects.toThrow(WrongPasswordError)
  await vault.changePassword(MASTER, next)

  await expect(reopen()).rejects.toThrow(WrongPasswordError)
  const again = await Vault.unlock(next, newApi(), quickArgon2)
  expect(again.entries.map((e) => e.password)).toEqual(['S3cret-bank', 'S3cret-mail'])
  expect(again.header.kdf.salt).not.toBe(before.header.kdf.salt)

  const file = store.rawFile()
  for (const old of [before.header.wrappedKey, before.manifest, ...before.items])
    expect(containsBytes(file, Buffer.from(old.ct, 'base64').subarray(0, 32))).toBe(false)
})

test('a deleted entry’s ciphertext is wiped from the file', async () => {
  const { store, vault, bank } = await vaultWithTwo()
  const ct = Buffer.from(store.snapshot().items.find((i) => i.id === bank.id)!.ct, 'base64').subarray(0, 32)
  expect(containsBytes(store.rawFile(), ct)).toBe(true)
  await vault.remove(bank.id)
  expect(containsBytes(store.rawFile(), ct)).toBe(false)
})
