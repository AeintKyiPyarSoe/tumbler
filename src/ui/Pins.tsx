import { type CSSProperties, useEffect, useState } from 'react'

const COUNT = 15
/** Key pin lengths, like the cuts on a real key. */
const CUTS = [44, 62, 38, 70, 52, 58, 40, 66, 48, 72, 42, 56, 64, 46, 60]

const offset = () => (Math.random() < 0.5 ? -1 : 1) * (10 + Math.random() * 26)

export type PinState = 'locked' | 'working' | 'open'

/**
 * A pin-tumbler lock seen from the side. Every pair of pins must meet at the
 * shear line before the plug can move. Movement is random and never derived
 * from what is typed, so it gives nothing away to someone watching.
 */
export function Pins({ state, nudge }: { state: PinState; nudge: number }) {
  const [offsets, setOffsets] = useState(() => CUTS.map(offset))

  useEffect(() => {
    if (nudge) setOffsets((old) => old.map((y) => (Math.random() < 0.3 ? offset() : y)))
  }, [nudge])

  return (
    <div className="pins" data-state={state} aria-hidden="true">
      {offsets.map((y, i) => (
        <span
          key={i}
          className="chamber"
          style={{ '--y': `${state === 'open' ? 0 : y}px`, '--cut': `${CUTS[i]}px`, '--delay': `${(i % COUNT) * -90}ms` } as CSSProperties}
        >
          <i className="spring" />
          <i className="driver" />
          <i className="key-pin" />
        </span>
      ))}
    </div>
  )
}

const HUES = ['#2340c8', '#c0392b', '#1d7a55', '#8a3fa8', '#b36b00', '#0d7490']

/** A small key-cut mark drawn from an entry's random id, to tell rows apart. */
export function CutMark({ id }: { id: string }) {
  const hex = id.replaceAll('-', '')
  const cuts = [0, 1, 2, 3, 4].map((i) => 6 + (parseInt(hex[i]!, 16) % 6) * 3)
  return (
    <svg className="cut-mark" viewBox="0 0 34 30" width="34" height="30" fill={HUES[parseInt(hex.slice(5, 7), 16) % HUES.length]} aria-hidden="true">
      {cuts.map((h, i) => <rect key={i} x={1 + i * 6.6} y={(30 - h) / 2} width="4.600" height={h} rx="1.200" />)}
    </svg>
  )
}
