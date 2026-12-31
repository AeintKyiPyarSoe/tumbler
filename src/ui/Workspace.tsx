import { useCallback, useEffect, useRef, useState } from 'react'
import { clearClipboard, CLEAR_AFTER_S, copySecret } from '../lib/clipboard.ts'
import { getLockMinutes, lastSeenRev, rememberRev } from '../lib/prefs.ts'
import { ApiError } from '../vault/api.ts'
import type { Vault } from '../vault/vault.ts'
import { Checkup } from './Checkup.tsx'
import { explain } from './errors.ts'
import { Passwords } from './Passwords.tsx'
import { SignInAgain } from './SignInAgain.tsx'
import { Settings } from './Settings.tsx'
import { ThiefView } from './ThiefView.tsx'

const TABS = ['Passwords', 'Checkup', 'Thief’s view', 'Settings'] as const
type Tab = (typeof TABS)[number]

/** Locking reloads the page, so the browser discards every key and secret in memory. */
async function lock(vault: Vault) {
  await Promise.allSettled([vault.api.lock(), clearClipboard()])
  location.reload()
}

/** What every screen needs: run a change, say something, copy a secret. */
export interface Tools {
  vault: Vault
  run(work: () => Promise<unknown>, done?: string): Promise<boolean>
  say(message: string): void
  copy(what: string, value: string): void
}

export function Workspace({ vault }: { vault: Vault }) {
  const [tab, setTab] = useState<Tab>('Passwords')
  const [selected, setSelected] = useState<string>()
  const [toast, setToast] = useState({ text: '', id: 0 })
  const [lockMinutes, setLockMinutes] = useState(getLockMinutes)
  const [, refresh] = useState(0)
  const [rolledBack, setRolledBack] = useState(() => vault.rev < lastSeenRev(vault.header.vaultId))
  const [signedOut, setSignedOut] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const lastActive = useRef(Date.now())
  const lastPing = useRef(Date.now())

  const say = useCallback((text: string) => setToast((t) => ({ text, id: t.id + 1 })), [])
  useEffect(() => {
    if (!toast.text) return
    const timer = setTimeout(() => setToast((t) => ({ ...t, text: '' })), 4500)
    return () => clearTimeout(timer)
  }, [toast.id])

  useEffect(() => {
    if (!rolledBack) rememberRev(vault.header.vaultId, vault.rev)
  })

  useEffect(() => {
    const active = () => (lastActive.current = Date.now())
    // Compares clock times, so waking from sleep locks at once.
    const check = () => {
      if (Date.now() - lastActive.current > lockMinutes * 60_000) return void lock(vault)
      // The server sees requests, not typing, so tell it this page is still in use.
      if (Date.now() - lastPing.current < 60_000) return
      lastPing.current = Date.now()
      vault.api.keepAlive().catch(() => {}) // the next save says what is wrong
    }
    const timer = setInterval(check, 5_000)
    const back = () => check()
    document.addEventListener('visibilitychange', back)
    for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel']) window.addEventListener(type, active, { passive: true })
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', back)
      for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel']) window.removeEventListener(type, active)
    }
  }, [vault, lockMinutes])

  const tools: Tools = {
    vault,
    say,
    async run(work, done) {
      try {
        await work()
        refresh((n) => n + 1)
        if (done) say(done)
        return true
      } catch (error) {
        if (error instanceof ApiError && error.code === 'locked') setSignedOut(true)
        else say(explain(error))
        return false
      }
    },
    copy(what, value) {
      copySecret(value).then(
        () => say(`${what} copied. The clipboard clears in ${CLEAR_AFTER_S} s.`),
        () => say('The browser refused to copy.'),
      )
    },
  }
  const show = (id: string) => {
    setSelected(id)
    setTab('Passwords')
  }

  return (
    <>
      {signedOut && <SignInAgain vault={vault} onDone={() => setSignedOut(false)} onLock={() => lock(vault)} />}
      <div className="workspace" inert={signedOut}>
        <header>
          <img src="/icon.svg" alt="" width="28" height="28" />
          <nav aria-label="Main">
            {TABS.map((t) => (
              <button key={t} aria-current={t === tab ? 'page' : undefined} onClick={() => { setTab(t); setSelected(undefined) }}>{t}</button>
            ))}
          </nav>
          <button className="lock-button" onClick={() => lock(vault)}>Lock</button>
        </header>

        {rolledBack && (
          <div className="alarm" role="alert">
            <p><strong>This vault is older than the one you last used here.</strong> If you didn’t put back an old copy yourself, someone else may have.</p>
            <button onClick={() => setRolledBack(false)}>I did this</button>
          </div>
        )}
        {vault.damage.length > 0 && (
          <div className="alarm" role="alert">
            <p>
              <strong>{vault.damage.length} {vault.damage.length === 1 ? 'entry was' : 'entries were'} changed outside Tumbler.</strong>{' '}
              {(['altered', 'missing', 'unexpected'] as const)
                .map((kind) => [vault.damage.filter((d) => d.kind === kind).length, kind] as const)
                .filter(([n]) => n).map(([n, kind]) => `${n} ${kind}`).join(', ')}. The rest are intact. Restore a backup to get them back.
            </p>
            {discarding ? (
              <p className="confirm">
                Remove for good?
                <button className="danger" onClick={() => { setDiscarding(false); void tools.run(() => vault.discardDamage(), 'Damaged entries removed.') }}>Remove</button>
                <button onClick={() => setDiscarding(false)} autoFocus>Keep them</button>
              </p>
            ) : (
              <button onClick={() => setDiscarding(true)}>Remove them</button>
            )}
          </div>
        )}

        {tab === 'Passwords' && <Passwords tools={tools} selected={selected} onSelect={setSelected} />}
        {tab === 'Checkup' && <Checkup entries={vault.entries} onShow={show} />}
        {tab === 'Thief’s view' && <ThiefView vault={vault} />}
        {tab === 'Settings' && <Settings tools={tools} lockMinutes={lockMinutes} onLockMinutes={setLockMinutes} />}

        <div className="toast" role="status" data-on={!!toast.text}>{toast.text}</div>
      </div>
    </>
  )
}
