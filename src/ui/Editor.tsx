import { type FormEvent, useState } from 'react'
import { blankFields, EntryFields } from '../vault/entry.ts'
import { Generator } from './Generator.tsx'
import { SecretInput } from './SecretInput.tsx'
import { StrengthMeter, useStrength } from './Strength.tsx'

interface Props {
  initial: EntryFields | undefined
  onSave(fields: EntryFields): Promise<void>
  onCancel(): void
}

export function Editor({ initial, onSave, onCancel }: Props) {
  const [fields, setFields] = useState<EntryFields>(() => EntryFields.parse(initial ?? { ...blankFields, title: '-' }))
  const [title, setTitle] = useState(initial?.title ?? '')
  const [generating, setGenerating] = useState(false)
  const [saving, setSaving] = useState(false)
  const strength = useStrength(fields.password, [title, fields.username])
  const set = (key: keyof EntryFields) => (value: string) => setFields((f) => ({ ...f, [key]: value }))

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
    setSaving(true)
    await onSave({ ...fields, title: title.trim(), url: fields.url.trim() })
    setSaving(false)
  }

  return (
    <form className="editor" onSubmit={submit} autoComplete="off">
      <h1>{initial ? `Edit ${initial.title}` : 'Add a password'}</h1>
      <label className="field">
        Name
        <input value={title} onChange={(e) => setTitle(e.target.value)} required pattern=".*\S.*" title="Give it a name" maxLength={200} autoFocus />
      </label>
      <label className="field">
        Username or email
        <input value={fields.username} onChange={(e) => set('username')(e.target.value)} maxLength={500} autoCapitalize="none" spellCheck={false} />
      </label>
      <SecretInput label="Password" value={fields.password} onChange={set('password')} maxLength={5000} />
      <div className="under-password">
        <StrengthMeter strength={strength} />
        <button type="button" onClick={() => setGenerating(!generating)} aria-expanded={generating}>{generating ? 'Done' : 'Generate'}</button>
      </div>
      {generating && <Generator value={fields.password} onPick={set('password')} />}
      <label className="field">
        Website
        <input value={fields.url} onChange={(e) => set('url')(e.target.value)} maxLength={2000} inputMode="url" autoCapitalize="none" spellCheck={false} />
      </label>
      <label className="field">
        Notes
        <textarea value={fields.notes} onChange={(e) => set('notes')(e.target.value)} maxLength={50000} rows={3} />
      </label>
      <div className="actions">
        <button className="primary" type="submit" disabled={saving}>Save</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}
