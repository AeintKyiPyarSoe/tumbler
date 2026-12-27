import { type FormEvent, useRef, useState } from 'react'
import { argon2InWorker } from '../crypto/argon2.browser.ts'
import { generatePassphrase } from '../lib/random.ts'
import type { Api } from '../vault/api.ts'
import { Vault } from '../vault/vault.ts'
import { explain } from './errors.ts'
import { Pins, type PinState } from './Pins.tsx'
import { SecretInput } from './SecretInput.tsx'
import { StrengthMeter, useStrength } from './Strength.tsx'

interface Props {
  api: Api
  exists: boolean
  onOpen(vault: Vault): void
  onGone(): void
}

export const MIN_LENGTH = 12

export function LockScreen({ api, exists, onOpen, onGone }: Props) {
  const [mode, setMode] = useState<'unlock' | 'create' | 'restore'>(exists ? 'unlock' : 'create')
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [suggested, setSuggested] = useState('')
  const [error, setError] = useState('')
  const [pins, setPins] = useState<PinState>('locked')
  const [nudge, setNudge] = useState(0)
  const [leaving, setLeaving] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const strength = useStrength(mode === 'create' ? password : '')
  const busy = pins !== 'locked'

  const type = (set: (v: string) => void) => (value: string) => {
    set(value)
    setNudge((n) => n + 1)
    setError('')
  }

  const suggest = async () => {
    const { words } = await import('../lib/strength.ts')
    const phrase = generatePassphrase(words, 6)
    setPassword(phrase)
    setRepeat('')
    setNudge((n) => n + 1)
    setSuggested(phrase)
    setError('')
  }

  const open = async (): Promise<Vault> => {
    if (mode === 'unlock') return Vault.unlock(password, api, argon2InWorker)
    if (mode === 'create') return Vault.create(password, api, argon2InWorker)
    return Vault.restore(await file.current!.files![0]!.text(), password, api, argon2InWorker)
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    if (mode === 'create') {
      if (password.length < MIN_LENGTH) return setError(`Use at least ${MIN_LENGTH} characters.`)
      if (!strength || strength.score < 3) return setError('That is too easy to guess. Add more unrelated words.')
      if (password !== repeat) return setError('The two passwords don’t match.')
    }
    if (mode === 'restore' && !file.current?.files?.length) return setError('Choose your backup file first.')
    setPins('working')
    setError('')
    try {
      const vault = await open()
      setPins('open')
      setPassword('')
      setRepeat('')
      await new Promise((done) => setTimeout(done, 380))
      onOpen(vault)
      setLeaving(true)
      setTimeout(onGone, 520)
    } catch (e) {
      setPins('locked')
      setNudge((n) => n + 1)
      setError(explain(e))
    }
  }

  const switchTo = (next: typeof mode) => {
    setMode(next)
    setError('')
    setPassword('')
    setRepeat('')
    setSuggested('')
  }

  return (
    <main className="lock" data-leaving={leaving}>
      <div className="housing">
        <p className="wordmark">Tumbler</p>
      </div>
      <div className="plug">
        <Pins state={pins} nudge={nudge} />
        <form onSubmit={submit}>
          <div className="intro">
            <h1>{{ unlock: 'Unlock your vault', create: 'Make your vault', restore: 'Restore a backup' }[mode]}</h1>
            {mode === 'create' && (
              <p className="lede">One password opens everything. It never leaves this page and can’t be reset, so write it down somewhere safe.</p>
            )}
          </div>
          <div className="fields">
            {mode === 'restore' && (
              <div className="field">
                <label htmlFor="backup">Backup file</label>
                <input id="backup" ref={file} type="file" accept=".json" onChange={() => setError('')} />
              </div>
            )}
            <SecretInput
              label={mode === 'restore' ? 'Its master password' : 'Master password'}
              value={password}
              onChange={type(setPassword)}
              autoFocus
              required
              readOnly={busy}
            />
            {mode === 'create' && (
              <>
                <StrengthMeter strength={strength} />
                {suggested && suggested === password && <p className="suggested">Write this down: <code>{suggested}</code></p>}
                <SecretInput label="Type it again" value={repeat} onChange={(v) => { setRepeat(v); setNudge((n) => n + 1); setError('') }} required readOnly={busy} />
              </>
            )}
            <p className="error" role="alert">{error}</p>
            <div className="actions">
              <button className="primary" type="submit" aria-disabled={busy}>
                {busy ? 'Working…' : { unlock: 'Unlock', create: 'Create vault', restore: 'Restore' }[mode]}
              </button>
              {mode === 'create' && <button type="button" onClick={suggest} disabled={busy}>Suggest one</button>}
              {mode === 'create' && <button type="button" onClick={() => switchTo('restore')} disabled={busy}>I have a backup</button>}
              {mode === 'restore' && <button type="button" onClick={() => switchTo('create')} disabled={busy}>Make a new vault</button>}
            </div>
          </div>
        </form>
      </div>
    </main>
  )
}
