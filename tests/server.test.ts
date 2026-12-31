import { expect, test } from 'vitest'
import { Sessions, Throttle } from '../server/auth.ts'
import { Vault } from '../src/vault/vault.ts'
import { HOST, MASTER, quickArgon2, setup } from './harness.ts'

const json = (body: unknown, headers = {}) => ({
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
})
const wrong = { authKey: btoa('x'.repeat(32)) }

test('ciphertext needs a session', async () => {
  const { newApi, request } = setup()
  await Vault.create(MASTER, newApi(), quickArgon2)
  for (const path of ['snapshot', 'raw']) expect((await request(`/api/${path}`)).status).toBe(401)
  for (const path of ['commit', 'rekey', 'keep-alive']) expect((await request(`/api/${path}`, json({}))).status).toBe(401)
  expect((await request('/api/snapshot', { headers: { Authorization: 'Bearer guess' } })).status).toBe(401)
})

test('other hosts, other origins and form posts are turned away', async () => {
  const { request } = setup()
  expect((await request('/api/status')).status).toBe(200)
  expect((await request('/api/status', { headers: { host: 'evil.example' } })).status).toBe(403)
  expect((await request('/api/status', { headers: { origin: 'https://evil.example' } })).status).toBe(403)
  expect((await request('/api/status', { headers: { origin: `http://${HOST}` } })).status).toBe(200)
  expect((await request('/api/unlock', { ...json(wrong), headers: { 'Content-Type': 'text/plain' } })).status).toBe(400)
})

test('responses carry a strict content security policy, refusals included', async () => {
  const { request } = setup()
  for (const headers of [{}, { host: 'evil.example' }, { origin: 'https://evil.example' }]) {
    const csp = (await request('/api/status', { headers: headers as Record<string, string> })).headers.get('content-security-policy')
    expect(csp).toContain("default-src 'none'")
    expect(csp).not.toMatch(/unsafe-inline|'unsafe-eval'/)
  }
})

test('repeated wrong guesses are slowed down', async () => {
  const { newApi, request } = setup()
  await Vault.create(MASTER, newApi(), quickArgon2)
  const codes: number[] = []
  for (let i = 0; i < 6; i++) codes.push((await request('/api/unlock', json(wrong))).status)
  expect(codes).toEqual([401, 401, 401, 401, 401, 429])
})

test('the wait doubles up to a minute, and success clears it', () => {
  const throttle = new Throttle()
  const waits = Array.from({ length: 13 }, () => (throttle.fail(0), throttle.wait(0)))
  expect(waits).toEqual([0, 0, 0, 0, 1, 2, 4, 8, 16, 32, 60, 60, 60])
  throttle.reset()
  expect(throttle.wait(0)).toBe(0)
})

test('idle sessions expire', () => {
  const sessions = new Sessions()
  const token = sessions.start(0)
  expect(sessions.touch(token, 19 * 60_000)).toBe(true)
  expect(sessions.touch(token, 38 * 60_000)).toBe(true)
  expect(sessions.touch(token, 59 * 60_000)).toBe(false)
})
