import { useCallback, useEffect, useState } from 'react'
import { type CharSet, generatePassphrase, generatePassword } from '../lib/random.ts'
import { Coloured } from './Coloured.tsx'

const SETS: [CharSet, string][] = [['lower', 'a–z'], ['upper', 'A–Z'], ['digits', '0–9'], ['symbols', '!@#']]

export function Generator({ value, onPick }: { value: string; onPick(password: string): void }) {
  const [kind, setKind] = useState<'characters' | 'words'>('characters')
  const [length, setLength] = useState(20)
  const [count, setCount] = useState(6)
  const [use, setUse] = useState<CharSet[]>(['lower', 'upper', 'digits', 'symbols'])

  const generate = useCallback(async () => {
    if (kind === 'characters') onPick(generatePassword(length, use))
    else onPick(generatePassphrase((await import('../lib/strength.ts')).words, count))
    // onPick is a state setter wrapper; including it would generate on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, length, count, use])
  useEffect(() => void generate(), [generate])

  return (
    <fieldset className="generator">
      <legend className="visually-hidden">Password generator</legend>
      <div className="segments">
        {(['characters', 'words'] as const).map((k) => (
          <button key={k} type="button" aria-pressed={k === kind} onClick={() => setKind(k)}>{k === 'words' ? 'Words' : 'Characters'}</button>
        ))}
      </div>
      {kind === 'characters' ? (
        <>
          <label className="slider">
            <span>{length} characters</span>
            <input type="range" min={8} max={64} value={length} onChange={(e) => setLength(+e.target.value)} />
          </label>
          <div className="checks">
            {SETS.map(([set, label]) => (
              <label key={set}>
                <input
                  type="checkbox"
                  checked={use.includes(set)}
                  disabled={use.length === 1 && use[0] === set}
                  onChange={(e) => setUse(e.target.checked ? [...use, set] : use.filter((s) => s !== set))}
                />
                {label}
              </label>
            ))}
          </div>
        </>
      ) : (
        <label className="slider">
          <span>{count} words</span>
          <input type="range" min={4} max={10} value={count} onChange={(e) => setCount(+e.target.value)} />
        </label>
      )}
      <p className="generated"><Coloured text={value} /></p>
      <button type="button" onClick={generate}>Another</button>
    </fieldset>
  )
}
