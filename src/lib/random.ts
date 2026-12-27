/** A uniform integer in [0, max). Rejection sampling removes the bias of `% max`. */
export function randomInt(max: number): number {
  const limit = Math.floor(2 ** 32 / max) * max
  const buffer = new Uint32Array(1)
  do crypto.getRandomValues(buffer)
  while (buffer[0]! >= limit)
  return buffer[0]! % max
}

const pick = <T>(list: ArrayLike<T>): T => list[randomInt(list.length)]!

const SETS = {
  lower: 'abcdefghijklmnopqrstuvwxyz',
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digits: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{};:,.?/',
}
export type CharSet = keyof typeof SETS

export function generatePassword(length: number, use: CharSet[]): string {
  const sets = use.map((name) => SETS[name])
  if (!sets.length || length < sets.length) throw new RangeError('Nothing to choose from')
  const alphabet = sets.join('')
  // Redrawing the whole password keeps every allowed result equally likely,
  // which forcing a digit into a fixed position would not.
  for (;;) {
    const password = Array.from({ length }, () => pick(alphabet)).join('')
    if (sets.every((set) => [...set].some((c) => password.includes(c)))) return password
  }
}

export const generatePassphrase = (words: readonly string[], count: number): string =>
  Array.from({ length: count }, () => pick(words)).join('-')
