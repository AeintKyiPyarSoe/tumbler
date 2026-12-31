// @vitest-environment page
// The real interface, on a real server and vault file.
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import { Workspace } from '../src/ui/Workspace.tsx'
import { Vault } from '../src/vault/vault.ts'
import { login, MASTER, quickArgon2, setup } from './harness.ts'

const MINUTE = 60_000
const reload = vi.fn()

/** Does something, then gives React a moment to draw the result. */
async function step(work: () => unknown) {
  await work()
  await new Promise((done) => setTimeout(done, 5))
}

beforeEach(() => {
  vi.spyOn(window.location, 'reload').mockImplementation(reload)
  reload.mockClear()
  localStorage.clear()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

async function show(vault: Vault) {
  const box = document.body.appendChild(document.createElement('div'))
  const root = createRoot(box)
  await step(() => root.render(<Workspace vault={vault} />))
  onTestFinished(() => {
    root.unmount()
    box.remove()
  })
}
const button = (name: string) => {
  const found = [...document.querySelectorAll('button')].find((b) => b.textContent === name)
  if (!found) throw new Error(`No “${name}” button`)
  return found
}
const field = (label: string) => {
  const found = [...document.querySelectorAll('label')].find((l) => l.textContent!.trim() === label)
  return (found?.querySelector('input') ?? document.getElementById(found!.htmlFor)) as HTMLInputElement
}
const click = (name: string) => step(() => button(name).click())
const type = (label: string, text: string) =>
  step(() => {
    const input = field(label)
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
const seen = (text: string) => vi.waitFor(() => expect(document.body.textContent).toContain(text), 5_000)

/** Only the clock and intervals are faked: encryption still needs real time to finish. */
const fakeClock = () => vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })

test('a page in use stays signed in, however long nothing is saved', async () => {
  fakeClock()
  const { newApi } = setup()
  await show(await Vault.create(MASTER, newApi(), quickArgon2))
  await click('Add')
  await type('Name', 'Slowly typed')
  for (let minute = 0; minute < 45; minute++) {
    window.dispatchEvent(new Event('keydown'))
    await step(() => vi.advanceTimersByTimeAsync(MINUTE))
  }
  await click('Save')
  await seen('Saved and encrypted.')
  expect(reload).not.toHaveBeenCalled()
  expect((await Vault.unlock(MASTER, newApi(), quickArgon2)).entries.map((e) => e.title)).toEqual(['Slowly typed'])
})

test('an idle page still locks itself', async () => {
  fakeClock()
  const { newApi } = setup()
  const vault = await Vault.create(MASTER, newApi(), quickArgon2)
  await show(vault)
  await step(() => vi.advanceTimersByTimeAsync(4 * MINUTE))
  expect(reload).not.toHaveBeenCalled()
  await step(() => vi.advanceTimersByTimeAsync(2 * MINUTE))
  await vi.waitFor(() => expect(reload).toHaveBeenCalled())
  await expect(vault.add(login('Late', 'x'))).rejects.toMatchObject({ code: 'locked' })
})

test('a save after the session ended asks for the password and keeps what was typed', async () => {
  const { newApi } = setup()
  const vault = await Vault.create(MASTER, newApi(), quickArgon2)
  await show(vault)
  await click('Add')
  await type('Name', 'Half finished')
  await vault.api.lock() // as when Tumbler is restarted
  await click('Save')
  await seen('Unlock to carry on')
  expect(document.querySelector('.workspace')!.hasAttribute('inert')).toBe(true)

  await type('Master password', 'not the password')
  await click('Unlock')
  await seen('That isn’t the master password')
  await type('Master password', MASTER)
  await click('Unlock')
  await vi.waitFor(() => expect(document.querySelector('[role=dialog]')).toBeNull())
  expect(field('Name').value).toBe('Half finished')
  await click('Save')
  await seen('Saved and encrypted.')
  expect(vault.entries.map((e) => e.title)).toEqual(['Half finished'])
  expect(reload).not.toHaveBeenCalled()
})

test('damaged entries are removed only after a second click', async () => {
  const { newApi, tamper } = setup()
  await (await Vault.create(MASTER, newApi(), quickArgon2)).add(login('Bank', 'S3cret-bank'))
  tamper((db) => db.exec('DELETE FROM items'))
  const vault = await Vault.unlock(MASTER, newApi(), quickArgon2)
  await show(vault)
  await click('Remove them')
  expect(vault.damage).toHaveLength(1)
  await click('Keep them')
  await click('Remove them')
  await click('Remove')
  await seen('Damaged entries removed.')
  expect(vault.damage).toHaveLength(0)
})
