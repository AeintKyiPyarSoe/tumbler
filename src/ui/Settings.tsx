import { type FormEvent, useRef, useState } from 'react'
import { importCsv } from '../lib/csv.ts'
import { LOCK_CHOICES, setLockMinutes } from '../lib/prefs.ts'
import { WrongPasswordError } from '../vault/vault.ts'
import { explain } from './errors.ts'
import { MIN_LENGTH } from './LockScreen.tsx'
import { SecretInput } from './SecretInput.tsx'
import { StrengthMeter, useStrength } from './Strength.tsx'
import type { Tools } from './Workspace.tsx'

interface Props {
  tools: Tools
  lockMinutes: number
  onLockMinutes(minutes: number): void
}

export function Settings({ tools, lockMinutes, onLockMinutes }: Props) {
  const { vault, run, say } = tools
  const csv = useRef<HTMLInputElement>(null)

  const backup = () =>
    run(async () => {
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([await vault.backup()], { type: 'application/json' }))
      link.download = `vault-${new Date().toISOString().slice(0, 10)}.tumbler.json`
      link.click()
      URL.revokeObjectURL(link.href)
    }, 'Encrypted backup saved to your downloads.')

  const importFile = async () => {
    const file = csv.current!.files?.[0]
    csv.current!.value = ''
    if (!file) return
    try {
      const { entries, skipped } = importCsv(await file.text())
      if (!entries.length) return say('That file has no passwords in it.')
      await run(() => vault.add(...entries), skipped
        ? `${entries.length} imported. ${skipped} skipped because something in them is too long: add those by hand, then delete the CSV. It isn’t encrypted.`
        : `${entries.length} imported. Now delete the CSV: it isn’t encrypted.`)
    } catch (error) {
      say(explain(error))
    }
  }

  return (
    <main className="page settings">
      <h1>Settings</h1>
      <section>
        <h2>Lock when idle</h2>
        <div className="segments">
          {LOCK_CHOICES.map((m) => (
            <button key={m} aria-pressed={m === lockMinutes} onClick={() => { setLockMinutes(m); onLockMinutes(m) }}>{m} min</button>
          ))}
        </div>
      </section>
      <section>
        <h2>Back up</h2>
        <p>The backup is encrypted. It opens only with the master password you have today.</p>
        <button onClick={backup}>Save a backup</button>
        <p className="quiet">To restore one, stop Tumbler, move the vault file somewhere else, start again and choose “I have a backup”.</p>
      </section>
      <section>
        <h2>Import</h2>
        <p>Takes a CSV file exported from Chrome, Edge, Firefox or Bitwarden. Two-factor keys, custom fields and folders are kept in each entry’s notes.</p>
        <button onClick={() => csv.current!.click()}>Choose a CSV file</button>
        <input ref={csv} type="file" accept=".csv,text/csv" hidden onChange={importFile} />
      </section>
      <ChangePassword tools={tools} />
    </main>
  )
}

function ChangePassword({ tools: { vault, run } }: { tools: Tools }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const strength = useStrength(next)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    if (next.length < MIN_LENGTH) return setError(`Use at least ${MIN_LENGTH} characters.`)
    if (!strength || strength.score < 3) return setError('The new password is too easy to guess.')
    if (next !== repeat) return setError('The two new passwords don’t match.')
    setError('')
    setBusy(true)
    await run(async () => {
      try {
        await vault.changePassword(current, next)
        setCurrent('')
        setNext('')
        setRepeat('')
      } catch (e) {
        if (!(e instanceof WrongPasswordError)) throw e
        setError('The current password is wrong.')
        throw e
      }
    }, 'Master password changed. Every entry was encrypted again.')
    setBusy(false)
  }

  return (
    <section>
      <h2>Change master password</h2>
      <p>Every entry is encrypted again with a new key. Older backups still need the old password.</p>
      <form onSubmit={submit}>
        <SecretInput label="Current password" value={current} onChange={setCurrent} required />
        <SecretInput label="New password" value={next} onChange={setNext} required />
        <StrengthMeter strength={strength} />
        <SecretInput label="New password again" value={repeat} onChange={setRepeat} required />
        <p className="error" role="alert">{error}</p>
        <button className="primary" disabled={busy}>{busy ? 'Encrypting again…' : 'Change it'}</button>
      </form>
    </section>
  )
}
