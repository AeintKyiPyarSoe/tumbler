import { type FormEvent, useEffect, useState } from 'react'
import { fromBase64 } from '../crypto/bytes.ts'
import { findBytes, findReadable } from '../lib/scan.ts'
import type { Vault } from '../vault/vault.ts'
import { explain } from './errors.ts'
import { SecretInput } from './SecretInput.tsx'

const ROWS = 14
const PAGE = ROWS * 16

function duration(seconds: number): string {
  const units: [number, string][] = [[31_557_600, 'year'], [86_400, 'day'], [3600, 'hour'], [60, 'minute'], [1, 'second']]
  const [size, unit] = units.find(([s]) => seconds >= s) ?? [1, 'second']
  const n = seconds / size
  if (unit === 'year' && n >= 1e6) return `${n >= 1e9 ? `${(n / 1e9).toLocaleString('en', { maximumFractionDigits: 0 })} billion` : `${Math.round(n / 1e6)} million`} years`
  const shown = Math.max(1, Math.round(n))
  return `${shown.toLocaleString('en')} ${unit}${shown === 1 ? '' : 's'}`
}

/** Shows the real vault file, and searches it for the secrets now on screen. */
export function ThiefView({ vault }: { vault: Vault }) {
  const [file, setFile] = useState<{ path: string; bytes: Uint8Array }>()
  const [error, setError] = useState('')
  const [page, setPage] = useState(0)

  useEffect(() => {
    vault.api.raw().then(
      (raw) => {
        // Open at the encrypted vault key, the part a thief would go for.
        setPage(Math.max(0, Math.floor(findBytes(raw.bytes, fromBase64(vault.header.wrappedKey.nonce)) / PAGE)))
        setFile(raw)
      },
      (e) => setError(explain(e)),
    )
  }, [vault])

  if (!file) return <main className="page"><h1>{error || 'Opening the file…'}</h1></main>

  // Very short values turn up in random bytes by chance, so they prove nothing.
  const secrets = [...new Set(vault.entries.flatMap((e) => [e.title, e.username, e.password, e.url, e.notes]))].filter((s) => s.length >= 4)
  const found = findReadable(file.bytes, secrets)
  const pages = Math.ceil(file.bytes.length / PAGE)
  const slice = file.bytes.subarray(page * PAGE, (page + 1) * PAGE)

  return (
    <main className="page thief">
      <h1>Suppose someone steals the file</h1>
      <p className="lede">This is the real vault file on your disk, read just now: <code>{file.path}</code></p>

      <section>
        <p className="verdict" data-bad={found.length > 0}>
          {!secrets.length
            ? 'Add a password, then come back to search the file for it.'
            : found.length
              ? `${found.length} of your ${secrets.length} secrets can be read in the file. That should never happen.`
              : `Searched all ${file.bytes.length.toLocaleString('en')} bytes for your ${secrets.length} names, usernames, passwords and notes. Found none.`}
        </p>
        <div className="hex" role="img" aria-label="Raw bytes of the vault file">
          {Array.from({ length: Math.ceil(slice.length / 16) }, (_, r) => {
            const row = [...slice.subarray(r * 16, r * 16 + 16)]
            return (
              <div key={r}>
                <span className="hex-at">{(page * PAGE + r * 16).toString(16).padStart(6, '0')}</span>
                <span className="hex-bytes">{row.map((b) => b.toString(16).padStart(2, '0')).join(' ')}</span>
                <span className="hex-text">{row.map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '·')).join('')}</span>
              </div>
            )
          })}
        </div>
        <div className="pager">
          <button onClick={() => setPage(page - 1)} disabled={page === 0}>Back</button>
          <label>
            <span className="visually-hidden">Position in the file</span>
            <input type="range" min={0} max={pages - 1} value={page} onChange={(e) => setPage(+e.target.value)} />
          </label>
          <button onClick={() => setPage(page + 1)} disabled={page >= pages - 1}>Next</button>
        </div>
      </section>

      <Guess vault={vault} />
    </main>
  )
}

function Guess({ vault }: { vault: Vault }) {
  const [guess, setGuess] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ right: boolean; seconds: number }>()
  const { memoryKiB, iterations } = vault.header.kdf

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    const start = performance.now()
    const right = await vault.tryAsThief(guess)
    setResult({ right, seconds: (performance.now() - start) / 1000 })
    setBusy(false)
  }

  // The attacker is given a thousand machines like this one.
  const time = (guesses: number) => duration((guesses * result!.seconds) / 1000 / 2)

  return (
    <section>
      <h2>Now guess the master password</h2>
      <p>No server and no limit on tries, just the file. Each guess still costs {memoryKiB / 1024} MiB of memory and {iterations} passes of Argon2id.</p>
      <form className="guess" onSubmit={submit}>
        <SecretInput label="Your guess" value={guess} onChange={setGuess} required />
        <button className="primary" disabled={busy}>{busy ? 'Trying…' : 'Try it'}</button>
      </form>
      <div role="status">
        {result && (
          <>
            <p className="verdict" data-bad={result.right}>
              {result.right ? 'That is the master password.' : 'Wrong.'} The guess took {result.seconds.toFixed(2)} s.
            </p>
            <table>
              <caption>Average time to find it with 1,000 computers as fast as this one</caption>
              <tbody>
                <tr><th scope="row">One of the 10 million most common passwords</th><td>{time(1e7)}</td></tr>
                <tr><th scope="row">8 random letters and digits</th><td>{time(62 ** 8)}</td></tr>
                <tr><th scope="row">6 random words, as Tumbler suggests</th><td>{time(4096 ** 6)}</td></tr>
              </tbody>
            </table>
          </>
        )}
      </div>
    </section>
  )
}
