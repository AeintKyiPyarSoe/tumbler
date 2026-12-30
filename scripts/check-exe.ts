/**
 * Runs the packed program against a throwaway vault, the way a person would:
 * make a vault, save a login, close Tumbler, start it again, unlock.
 */
import assert from 'node:assert/strict'
import { type ChildProcess, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { argon2 } from '../src/crypto/argon2.ts'
import { Api } from '../src/vault/api.ts'
import { Vault, WrongPasswordError } from '../src/vault/vault.ts'

const exe = resolve(process.argv[2] ?? 'release/Tumbler.exe')
const dir = mkdtempSync(join(tmpdir(), 'tumbler-exe-'))
const db = join(dir, 'ห้อง vault.db') // a path with a space and non-Latin letters
const port = '4499'
const base = `http://127.0.0.1:${port}`
const master = 'velvet-anchor-ninety-comet-Raft'
const api = () => new Api((url, init) => fetch(`${base}${url}`, init))
// NODE_OPTIONS must be ignored: this file does not exist, so obeying it would stop the start.
const env = { ...process.env, TUMBLER_PORT: port, NODE_OPTIONS: '--require=./must-not-load.cjs' }

const launch = () => {
  const child = spawn(exe, [db], { env, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  child.stdout.on('data', (d) => (output += d))
  child.stderr.on('data', (d) => (output += d))
  return { child, output: () => output }
}
async function start() {
  const run = launch()
  for (let i = 0; i < 150; i++) {
    if (run.child.exitCode !== null) break
    if (await fetch(`${base}/api/status`).then((r) => r.ok, () => false)) return run
    await new Promise((r) => setTimeout(r, 200))
  }
  run.child.kill()
  throw new Error(`Tumbler did not start:\n${run.output()}`)
}
async function stop(child: ChildProcess) {
  const closed = once(child, 'close')
  child.kill()
  await closed
}

const running: ChildProcess[] = []
try {
  const first = await start()
  running.push(first.child)
  console.log(first.output())

  const page = await fetch(`${base}/`)
  const html = await page.text()
  assert.match(page.headers.get('content-security-policy') ?? '', /default-src 'none'/)
  const links = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]!)
  assert.ok(links.some((l) => l.endsWith('.js')) && links.some((l) => l.endsWith('.css')), 'page links its script and styles')
  for (const link of links) assert.equal((await fetch(base + link)).status, 200, link)
  assert.equal((await fetch(`${base}/api/status`, { headers: { origin: 'http://localhost:5177' } })).status, 403)

  const vault = await Vault.create(master, api(), argon2)
  await vault.add({ title: 'Bank', username: 'me', password: 'S3cret-bank', url: 'https://bank.example', notes: '' })

  const second = launch()
  running.push(second.child)
  await once(second.child, 'close')
  assert.equal(second.child.exitCode, 1)
  assert.match(second.output(), /already in use/)

  await stop(first.child)
  assert.equal(readFileSync(db).includes('S3cret-bank'), false, 'nothing readable in the vault file')

  running.push((await start()).child)
  await assert.rejects(Vault.unlock('wrong password', api(), argon2), WrongPasswordError)
  const again = await Vault.unlock(master, api(), argon2)
  assert.equal(again.entries[0]?.password, 'S3cret-bank')
  console.log('The program works: saved, closed, reopened and unlocked a vault.')
} finally {
  for (const child of running) if (child.exitCode === null && child.signalCode === null) await stop(child)
  rmSync(dir, { recursive: true, force: true })
}
