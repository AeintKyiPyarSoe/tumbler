import { useEffect, useState } from 'react'
import type { Entry } from '../vault/entry.ts'
import { CutMark } from './Pins.tsx'

const YEAR = 365 * 24 * 3600_000

interface Finding {
  entry: Entry
  why: string
}

async function inspect(entries: Entry[], stopped: () => boolean) {
  const { measure } = await import('../lib/strength.ts')
  const used = entries.filter((e) => e.password)
  const owners = Map.groupBy(used, (e) => e.password)
  const reused: Finding[] = []
  const weak: Finding[] = []
  const old: Finding[] = []
  for (const [i, entry] of used.entries()) {
    if (i % 25 === 24) await new Promise((next) => setTimeout(next)) // keep the page responsive
    if (stopped()) return undefined
    const others = owners.get(entry.password)!.filter((e) => e !== entry)
    if (others.length) reused.push({ entry, why: `Same as ${others.slice(0, 2).map((e) => e.title).join(', ')}${others.length > 2 ? ` and ${others.length - 2} more` : ''}` })
    const strength = measure(entry.password, [entry.title, entry.username])
    if (strength.score < 3) weak.push({ entry, why: strength.advice || 'Easy to guess' })
    const years = Math.floor((Date.now() - entry.passwordChangedAt) / YEAR)
    if (years) old.push({ entry, why: `Not changed for ${years} ${years === 1 ? 'year' : 'years'}` })
  }
  return { reused, weak, old, total: used.length }
}

export function Checkup({ entries, onShow }: { entries: Entry[]; onShow(id: string): void }) {
  const [report, setReport] = useState<Awaited<ReturnType<typeof inspect>>>()
  useEffect(() => {
    let stopped = false
    inspect(entries, () => stopped).then((r) => r && setReport(r))
    return () => {
      stopped = true
    }
    // The list is rebuilt on each render; its content only changes with a save, on another tab.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!report) return <main className="page"><h1>Checking…</h1></main>
  const problems = new Set([...report.reused, ...report.weak, ...report.old].map((f) => f.entry.id)).size
  const groups = [
    ['Reused', 'A leak at one site opens the others.', report.reused],
    ['Weak', 'These could be guessed.', report.weak],
    ['Old', 'Worth changing if the site ever had a leak.', report.old],
  ] as const

  return (
    <main className="page">
      <h1>{!report.total ? 'Nothing to check yet' : problems ? `${problems} of ${report.total} need attention` : `All ${report.total} look good`}</h1>
      <p className="lede">Checked on this page. Nothing was sent anywhere.</p>
      {groups.filter(([, , found]) => found.length).map(([name, meaning, found]) => (
        <section key={name} className="findings">
          <h2>{name} <span>{found.length}</span></h2>
          <p className="quiet">{meaning}</p>
          <ul>
            {found.map(({ entry, why }) => (
              <li key={entry.id}>
                <button onClick={() => onShow(entry.id)}>
                  <CutMark id={entry.id} />
                  <span className="row-text"><b>{entry.title}</b><small>{why}</small></span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  )
}
