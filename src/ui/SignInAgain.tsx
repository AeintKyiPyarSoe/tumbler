import { type FormEvent, useState } from 'react'
import type { Vault } from '../vault/vault.ts'
import { explain } from './errors.ts'
import { SecretInput } from './SecretInput.tsx'

/** Shown over the page when the server ended its session, so nothing typed is lost. */
export function SignInAgain({ vault, onDone, onLock }: { vault: Vault; onDone(): void; onLock(): void }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await vault.signInAgain(password)
      onDone()
    } catch (e) {
      setError(explain(e))
      setBusy(false)
    }
  }

  return (
    <div className="over">
      <form role="dialog" aria-modal="true" aria-labelledby="again" onSubmit={submit}>
        <h2 id="again">Unlock to carry on</h2>
        <p>Tumbler was restarted, or another tab changed the master password. That last step was not saved, but what you typed is still here. Unlock, then try it again.</p>
        <SecretInput label="Master password" value={password} onChange={setPassword} required autoFocus />
        <p className="error" role="alert">{error}</p>
        <div className="actions">
          <button className="primary" type="submit" disabled={busy}>{busy ? 'Working…' : 'Unlock'}</button>
          <button type="button" onClick={onLock}>Lock and discard</button>
        </div>
      </form>
    </div>
  )
}
