/** Digits and symbols get their own colour, so 0/O and 1/l are never confused. */
export function Coloured({ text }: { text: string }) {
  return [...text].map((c, i) => (
    <span key={i} className={/\d/.test(c) ? 'digit' : /\p{L}/u.test(c) ? undefined : 'symbol'}>{c}</span>
  ))
}
