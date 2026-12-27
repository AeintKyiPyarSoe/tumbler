import { useMemo, useState } from 'react'
import type { Entry } from '../vault/entry.ts'
import { safeUrl } from '../vault/entry.ts'
import { Coloured } from './Coloured.tsx'
import { Editor } from './Editor.tsx'
import { CutMark } from './Pins.tsx'
import { LABELS, useStrength } from './Strength.tsx'
import type { Tools } from './Workspace.tsx'

interface Props {
  tools: Tools
  selected: string | undefined
  onSelect(id: string | undefined): void
}

export function Passwords({ tools, selected, onSelect }: Props) {
  const { vault, run } = tools
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<'new' | 'existing'>()
  const entries = vault.entries
  const entry = entries.find((e) => e.id === selected)

  const q = query.trim().toLowerCase()
  const shown = q ? entries.filter((e) => `${e.title}\n${e.username}\n${e.url}`.toLowerCase().includes(q)) : entries
  const pick = (id: string | undefined) => {
    setEditing(undefined)
    onSelect(id)
  }

  return (
    <main className="passwords" data-detail={!!(entry || editing)}>
      <section className="list" aria-label="Your passwords">
        <div className="list-tools">
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" aria-label="Search passwords" />
          <button className="primary" onClick={() => { onSelect(undefined); setEditing('new') }}>Add</button>
        </div>
        <ul>
          {shown.map((e) => (
            <li key={e.id}>
              <button aria-current={e.id === selected} onClick={() => pick(e.id)}>
                <CutMark id={e.id} />
                <span className="row-text"><b>{e.title}</b><small>{e.username || 'No username'}</small></span>
              </button>
            </li>
          ))}
        </ul>
        {q && !shown.length && <p className="quiet">Nothing matches “{query}”.</p>}
      </section>

      <section className="detail">
        {editing ? (
          <Editor
            key={editing === 'existing' ? entry?.id : 'new'}
            initial={editing === 'existing' ? entry : undefined}
            onCancel={() => setEditing(undefined)}
            onSave={async (fields) => {
              const ok = await run(async () => {
                if (editing === 'existing' && entry) await vault.update(entry.id, fields)
                else onSelect((await vault.add(fields))[0]!.id)
              }, 'Saved and encrypted.')
              if (ok) setEditing(undefined)
            }}
          />
        ) : entry ? (
          <Detail key={entry.id} entry={entry} tools={tools} onBack={() => pick(undefined)} onEdit={() => setEditing('existing')} />
        ) : (
          <div className="empty">
            <h1>{entries.length ? `${entries.length} ${entries.length === 1 ? 'password' : 'passwords'}` : 'Your vault is empty'}</h1>
            <p>{entries.length ? 'Pick one to see it.' : 'Add your first password, or import a CSV file from your browser in Settings.'}</p>
          </div>
        )}
      </section>
    </main>
  )
}

const date = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' })

function Detail({ entry, tools, onBack, onEdit }: { entry: Entry; tools: Tools; onBack(): void; onEdit(): void }) {
  const [revealed, setRevealed] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const strength = useStrength(entry.password, [entry.title, entry.username])
  const link = useMemo(() => safeUrl(entry.url), [entry.url])

  return (
    <article>
      <button className="back" onClick={onBack}>← All passwords</button>
      <div className="detail-head">
        <h1>{entry.title}</h1>
        <button onClick={onEdit}>Edit</button>
      </div>
      <dl>
        {entry.username && (
          <div>
            <dt>Username</dt>
            <dd className="mono">{entry.username}</dd>
            <button onClick={() => tools.copy('Username', entry.username)} aria-label="Copy username">Copy</button>
          </div>
        )}
        {entry.password && (
          <div>
            <dt>Password</dt>
            <dd className="mono secret">{revealed ? <Coloured text={entry.password} /> : '••••••••••••'}</dd>
            <button onClick={() => setRevealed(!revealed)} aria-pressed={revealed}>{revealed ? 'Hide' : 'Show'}</button>
            <button onClick={() => tools.copy('Password', entry.password)} aria-label="Copy password">Copy</button>
          </div>
        )}
        {entry.url && (
          <div>
            <dt>Website</dt>
            <dd>{link ? <a href={link} target="_blank" rel="noreferrer">{entry.url}</a> : entry.url}</dd>
          </div>
        )}
        {entry.notes && (
          <div>
            <dt>Notes</dt>
            <dd className="notes">{entry.notes}</dd>
          </div>
        )}
      </dl>
      <p className="quiet">
        {strength && `${LABELS[strength.score]}. `}Password last changed {date.format(entry.passwordChangedAt)}.
      </p>
      {confirming ? (
        <p className="confirm">
          Delete {entry.title} for good?
          <button className="danger" onClick={async () => { if (await tools.run(() => tools.vault.remove(entry.id), `${entry.title} deleted.`)) onBack() }}>Delete</button>
          <button onClick={() => setConfirming(false)} autoFocus>Keep it</button>
        </p>
      ) : (
        <button className="danger-quiet" onClick={() => setConfirming(true)}>Delete</button>
      )}
    </article>
  )
}
