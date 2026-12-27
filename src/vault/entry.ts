import { z } from 'zod'

export const EntryFields = z.object({
  title: z.string().min(1).max(200),
  username: z.string().max(500),
  password: z.string().max(5_000),
  url: z.string().max(2_000),
  notes: z.string().max(50_000),
})
export type EntryFields = z.infer<typeof EntryFields>

export const Entry = EntryFields.extend({
  id: z.uuid(),
  createdAt: z.number(),
  updatedAt: z.number(),
  passwordChangedAt: z.number(),
})
export type Entry = z.infer<typeof Entry>

export const blankFields: EntryFields = { title: '', username: '', password: '', url: '', notes: '' }

/** A clickable address, or undefined for anything that is not plain http(s). */
export function safeUrl(text: string): string | undefined {
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(text) && !/^[^/]+:\d/.test(text) ? text : `https://${text}`
  if (!text.trim() || !URL.canParse(candidate)) return undefined
  const url = new URL(candidate)
  return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined
}
