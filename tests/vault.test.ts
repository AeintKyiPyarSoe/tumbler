import { DatabaseSync } from 'node:sqlite'
import { expect, test, vi } from 'vitest'
import { containsBytes } from '../src/lib/scan.ts'
import { ApiError } from '../src/vault/api.ts'
import { EditConflictError, IntegrityError, Vault, WrongPasswordError } from '../src/vault/vault.ts'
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

async function sameEntryInTwoTabs() {
  const { newApi } = setup()
  const one = await Vault.create(MASTER, newApi(), quickArgon2)
  const [bank] = await one.add(login('Bank', 'old'))
  const two = await Vault.unlock(MASTER, newApi(), quickArgon2)
  return { one, two, id: bank!.id, stored: async () => (await Vault.unlock(MASTER, newApi(), quickArgon2)).entries }
}

test('editing the notes in one tab keeps a password changed in another', async () => {
  const { one, two, id, stored } = await sameEntryInTwoTabs()
  await one.update(id, login('Bank', 'new'))
  await two.update(id, login('Bank', 'old', { notes: 'from tab two' }))
  expect(await stored()).toMatchObject([{ password: 'new', notes: 'from tab two' }])
})

test('an edit is compared with the entry as it was when editing began', async () => {
  const { one, two, id, stored } = await sameEntryInTwoTabs()
  const opened = two.entries[0]!
  await one.update(id, login('Bank', 'new'))
  await two.add(login('Other', 'x')) // tab two now knows the new password, but its open form does not
  await two.update(id, login('Bank', 'old', { notes: 'from tab two' }), opened)
  expect((await stored())[0]).toMatchObject({ password: 'new', notes: 'from tab two' })
})

test('two different changes to the same field are refused, not overwritten', async () => {
  const { one, two, id, stored } = await sameEntryInTwoTabs()
  await one.update(id, login('Bank', 'from tab one'))
  await expect(two.update(id, login('Bank', 'from tab two'))).rejects.toThrow(EditConflictError)
  expect(await stored()).toMatchObject([{ password: 'from tab one' }])
})

test('an edit to an entry deleted in another tab is kept', async () => {
  const { one, two, id, stored } = await sameEntryInTwoTabs()
  await one.remove(id)
  await two.update(id, login('Bank', 'still needed'))
  expect(await stored()).toMatchObject([{ id, password: 'still needed' }])
})

test('signing in again follows a master password changed in another tab', async () => {
  const { one, two } = await sameEntryInTwoTabs()
  await one.changePassword(MASTER, 'another-long-master-password')
  await expect(two.add(login('Late', 'x'))).rejects.toMatchObject({ code: 'locked' })
  await expect(two.signInAgain(MASTER)).rejects.toThrow(WrongPasswordError)
  await two.signInAgain('another-long-master-password')
  await two.add(login('Late', 'x'))
  expect(two.entries.map((e) => e.title)).toEqual(['Bank', 'Late'])
})

test('a failed clean-up does not report a changed master password as unchanged', async () => {
  const { newApi, store } = setup()
  const vault = await Vault.create(MASTER, newApi(), quickArgon2)
  await vault.add(login('Bank', 'S3cret-bank'))
  const old = Buffer.from(store.snapshot().items[0]!.ct, 'base64').subarray(0, 32)
  const exec = DatabaseSync.prototype.exec
  const failing = vi.spyOn(DatabaseSync.prototype, 'exec').mockImplementation(function (this: DatabaseSync, sql) {
    if (sql === 'VACUUM') throw new Error('disk full')
    return exec.call(this, sql)
  })
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  await vault.changePassword(MASTER, 'another-long-master-password').finally(() => failing.mockRestore())
  expect(logged).toHaveBeenCalledOnce()
  logged.mockRestore()
  expect(containsBytes(store.rawFile(), old)).toBe(false)
  await vault.add(login('Next', 'x'))
  expect((await Vault.unlock('another-long-master-password', newApi(), quickArgon2)).entries).toHaveLength(2)
})

test('a vault stops at 20,000 entries, and still opens', async () => {
  const { newApi } = setup()
  const vault = await Vault.create(MASTER, newApi(), quickArgon2)
  await vault.add(...Array.from({ length: 20_000 }, (_, i) => login(`n${i}`, 'x')))
  await expect(vault.add(login('One more', 'x'))).rejects.toMatchObject({ code: 'vault_full' })
  const again = await Vault.unlock(MASTER, newApi(), quickArgon2)
  expect(again.entries).toHaveLength(20_000)
  await again.remove(again.entries[0]!.id)
  await again.add(login('One more', 'x'))
})

test('a vault filled to its size limit can still change password, back up and restore', async () => {
  const { newApi } = setup()
  const vault = await Vault.create(MASTER, newApi(), quickArgon2)
  const notes = '\u5b57'.repeat(50_000) // three bytes each
  const fill = async () => {
    for (;;) await vault.add(...Array.from({ length: 40 }, (_, i) => login(`n${i}`, 'x', { notes })))
  }
  await expect(fill()).rejects.toMatchObject({ code: 'vault_full' })
  const count = vault.entries.length
  expect(count).toBeGreaterThan(400)

  await vault.changePassword(MASTER, 'another-long-master-password')
  const there = setup()
  const restored = await Vault.restore(await vault.backup(), 'another-long-master-password', there.newApi(), quickArgon2)
  expect(restored.entries).toHaveLength(count)
}, 120_000)
