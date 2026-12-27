import { useDeferredValue, useEffect, useState } from 'react'
import type { Strength } from '../lib/strength.ts'

export const LABELS = ['Guessed at once', 'Very weak', 'Weak', 'Strong', 'Very strong']

export function useStrength(password: string, context: string[] = []): Strength | undefined {
  const value = useDeferredValue(password)
  const [strength, setStrength] = useState<Strength>()
  const key = context.join('\n')
  useEffect(() => {
    let current = true
    import('../lib/strength.ts').then(({ measure }) => {
      if (current) setStrength(value ? measure(value, key.split('\n').filter(Boolean)) : undefined)
    })
    return () => {
      current = false
    }
  }, [value, key])
  return strength
}

export function StrengthMeter({ strength }: { strength: Strength | undefined }) {
  return (
    <div className="strength" data-score={strength?.score} role="status">
      <span className="strength-bar" aria-hidden="true">{[0, 1, 2, 3, 4].map((i) => <i key={i} data-on={strength !== undefined && i <= strength.score} />)}</span>
      <span>{strength ? LABELS[strength.score] : ' '}</span>
      {strength && strength.score < 3 && strength.advice && <span className="strength-advice">{strength.advice}</span>}
    </div>
  )
}
