/** Where `needle` starts in `haystack`, byte for byte, or -1. */
export function findBytes(haystack: Uint8Array, needle: Uint8Array): number {
  if (!needle.length) return -1
  outer: for (let i = haystack.indexOf(needle[0]!); i !== -1; i = haystack.indexOf(needle[0]!, i + 1)) {
    for (let j = 1; j < needle.length; j++) if (haystack[i + j] !== needle[j]) continue outer
    return i
  }
  return -1
}

export const containsBytes = (haystack: Uint8Array, needle: Uint8Array) => findBytes(haystack, needle) !== -1

/** Which of these texts can be read in the bytes, as UTF-8 or UTF-16? */
export function findReadable(haystack: Uint8Array, texts: string[]): string[] {
  const utf16 = (t: string) => new Uint8Array(Uint16Array.from(t, (c) => c.charCodeAt(0)).buffer)
  return texts.filter((t) => containsBytes(haystack, new TextEncoder().encode(t)) || containsBytes(haystack, utf16(t)))
}
