import { expect, test } from 'vitest'
import { ApiError } from '../src/vault/api.ts'
import { IntegrityError, Vault, WrongPasswordError } from '../src/vault/vault.ts'
import { login, MASTER, quickArgon2, setup } from './harness.ts'

test('entries survive locking and unlocking', async () => {
  const { newApi } = setup()
  const vault = await Vault.create(MASTER, newApi(), quickArgon2)
  const [first] = await vault.add(login('Zoo', 'พระ-🔑-"quotes"\n'), login('Air', 'b'))
  await vault.update(first!.id, login('Zoo', 'พระ-🔑-"quotes"\n', { notes: 'edited' }))
  const again = await Vault.unlock(MASTER, newApi(), quickArgon2)
  expect(again.entries.map((e) => e.title)).toEqual(['Air', 'Zoo'])
  expect(again.entries[1]).toMatchObject({ notes: 'edited', password: 'พระ-🔑-"quotes"\n', passwordChangedAt: first!.passwordChangedAt })
})

test('two tabs can write without losing each other’s changes', async () => {
  const { newApi } = setup()
  const one = await Vault.create(MASTER, newApi(), quickArgon2)
  const two = await Vault.unlock(MASTER, newApi(), quickArgon2)
  await one.add(login('From one', '1'))
  await two.add(login('From two', '2'))
  await Promise.all([one.add(login('A', 'a')), one.add(login('B', 'b'))])
  expect((await Vault.unlock(MASTER, newApi(), quickArgon2)).entries.map((e) => e.title)).toEqual(['A', 'B', 'From one', 'From two'])
})

test('a second vault cannot overwrite the first', async () => {
  const { newApi } = setup()
  await Vault.create(MASTER, newApi(), quickArgon2)
  await expect(Vault.create('something else entirely', newApi(), quickArgon2)).rejects.toThrow(ApiError)
})

test('a backup restores on another machine, and only with its password', async () => {
  const here = setup()
  const vault = await Vault.create(MASTER, here.newApi(), quickArgon2)
  await vault.add(login('Bank', 'S3cret-bank'))
  const backup = await vault.backup()
  expect(backup).not.toContain('S3cret-bank')

  const there = setup()
  await expect(Vault.restore(backup, 'wrong password', there.newApi(), quickArgon2)).rejects.toThrow(WrongPasswordError)
  await expect(Vault.restore('{"nope":1}', MASTER, there.newApi(), quickArgon2)).rejects.toThrow(IntegrityError)
  expect(there.store.info()).toBeUndefined()
  await Vault.restore(backup, MASTER, there.newApi(), quickArgon2)
  expect((await Vault.unlock(MASTER, there.newApi(), quickArgon2)).entries[0]!.password).toBe('S3cret-bank')
})

test('locking ends the session on the server', async () => {
  const { newApi } = setup()
  const vault = await Vault.create(MASTER, newApi(), quickArgon2)
  const token = vault.api
  await token.lock()
  await expect(vault.add(login('Late', 'x'))).rejects.toMatchObject({ code: 'locked' })
})
