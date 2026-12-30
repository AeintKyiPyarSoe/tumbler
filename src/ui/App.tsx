import { useEffect, useState } from 'react'
import type { Status } from '../../shared/protocol.ts'
import { Api } from '../vault/api.ts'
import type { Vault } from '../vault/vault.ts'
import { LockScreen } from './LockScreen.tsx'
import { Workspace } from './Workspace.tsx'

const api = new Api()

export function App() {
  const [status, setStatus] = useState<Status | 'offline'>()
  const [vault, setVault] = useState<Vault>()
  const [lockGone, setLockGone] = useState(false)

  useEffect(() => {
    api.status().then(setStatus, () => setStatus('offline'))
  }, [])

  if (!status) return null
  if (status === 'offline')
    return (
      <main className="offline">
        <h1>Tumbler isn’t running</h1>
        <p>Open Tumbler.exe, or run <code>npm start</code>, then reload this page.</p>
      </main>
    )
  return (
    <>
      {vault && <Workspace vault={vault} />}
      {!lockGone && <LockScreen api={api} exists={status.exists} onOpen={setVault} onGone={() => setLockGone(true)} />}
    </>
  )
}
