import { EntryFields } from '../vault/entry.ts'

/** RFC 4180: quoted fields may hold commas, line breaks and doubled quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  const endField = () => {
    row.push(field)
    field = ''
  }
  const endRow = () => {
    endField()
    if (row.some((f) => f !== '')) rows.push(row)
    row = []
  }
  const input = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < input.length; i++) {
    const c = input[i]!
    if (quoted) {
      if (c !== '"') field += c
      else if (input[i + 1] === '"') field += input[++i]
      else quoted = false
    } else if (c === '"' && field === '') quoted = true
    else if (c === ',') endField()
    else if (c === '\n') endRow()
    else if (c !== '\r') field += c
  }
  endRow()
  return rows
}

// Column names used by Chrome, Edge, Firefox and Bitwarden exports.
const COLUMNS: Record<keyof EntryFields, string[]> = {
  title: ['name', 'title'],
  username: ['username', 'login_username', 'user'],
  password: ['password', 'login_password'],
  url: ['url', 'login_uri', 'website'],
  notes: ['note', 'notes'],
}

export function importCsv(text: string): { entries: EntryFields[]; skipped: number } {
  const [head = [], ...rows] = parseCsv(text)
  const names = head.map((h) => h.trim().toLowerCase())
  const column = Object.fromEntries(
    Object.entries(COLUMNS).map(([key, aliases]) => [key, names.findIndex((n) => aliases.includes(n))]),
  ) as Record<keyof EntryFields, number>
  if (column.password < 0) throw new Error('This file has no “password” column.')

  const entries: EntryFields[] = []
  for (const row of rows) {
    const get = (key: keyof EntryFields) => row[column[key]] ?? ''
    const url = get('url')
    const title = get('title') || (URL.canParse(url) ? new URL(url).hostname : '') || 'Untitled'
    const parsed = EntryFields.safeParse({ title, username: get('username'), password: get('password'), url, notes: get('notes') })
    if (parsed.success) entries.push(parsed.data)
  }
  return { entries, skipped: rows.length - entries.length }
}
