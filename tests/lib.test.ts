import { expect, test } from 'vitest'
import { importCsv } from '../src/lib/csv.ts'
import { generatePassphrase, generatePassword, randomInt } from '../src/lib/random.ts'
import { measure, words } from '../src/lib/strength.ts'
import { safeUrl } from '../src/vault/entry.ts'

test('random integers are uniform', () => {
  const counts = Array<number>(10).fill(0)
  for (let i = 0; i < 100_000; i++) counts[randomInt(10)]!++
  // Chi-squared, 9 degrees of freedom: a fair source exceeds 40 about once in 100,000 runs.
  expect(counts.reduce((sum, c) => sum + (c - 10_000) ** 2 / 10_000, 0)).toBeLessThan(40)
})

test('generated passwords have the asked length and every chosen kind of character', () => {
  for (let i = 0; i < 200; i++) {
    const p = generatePassword(8, ['lower', 'upper', 'digits', 'symbols'])
    expect(p).toHaveLength(8)
    for (const kind of [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z\d]/]) expect(p).toMatch(kind)
  }
  expect(generatePassword(30, ['digits'])).toMatch(/^\d{30}$/)
  expect(() => generatePassword(10, [])).toThrow()
})

test('passphrases draw from exactly 4,096 distinct words', () => {
  expect(new Set(words).size).toBe(4096)
  expect(generatePassphrase(words, 6).split('-')).toHaveLength(6)
})

test('strength tells common passwords from strong ones', () => {
  expect(measure('Password123!').score).toBeLessThan(3)
  expect(measure(generatePassphrase(words, 6)).score).toBe(4)
})

test('imports a Chrome export, with quotes, commas and line breaks', () => {
  const { entries, skipped } = importCsv(
    '\uFEFFname,url,username,password,note\r\nBank,https://bank.example,me,"a,""b""\nc",hello\r\n,https://mail.example/x,me,pw,\r\n',
  )
  expect(skipped).toBe(0)
  expect(entries).toEqual([
    { title: 'Bank', url: 'https://bank.example', username: 'me', password: 'a,"b"\nc', notes: 'hello' },
    { title: 'mail.example', url: 'https://mail.example/x', username: 'me', password: 'pw', notes: '' },
  ])
  expect(() => importCsv('a,b\n1,2')).toThrow(/password/)
})

test('only web addresses become links', () => {
  expect(safeUrl('github.com')).toBe('https://github.com/')
  expect(safeUrl('localhost:3000')).toBe('https://localhost:3000/')
  expect(safeUrl('http://a.example/b')).toBe('http://a.example/b')
  expect(safeUrl('javascript:alert(1)')).toBeUndefined()
  expect(safeUrl('data:text/html,x')).toBeUndefined()
  expect(safeUrl('')).toBeUndefined()
})

test('a Bitwarden export keeps two-factor keys, custom fields and folders in the notes', () => {
  const { entries } = importCsv(
    'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n' +
      'Work,1,login,Bank,my note,"PIN: 0000\nBranch: 7",0,https://bank.example,me,pw,EXAMPLESEED\n' +
      ',,login,Plain,,,0,,me,pw,\n',
  )
  expect(entries.map((e) => e.notes)).toEqual([
    'my note\nFolder: Work\nCustom fields: PIN: 0000\nBranch: 7\nTwo-factor key (TOTP): EXAMPLESEED',
    '',
  ])
})

test('a Firefox export brings no bookkeeping into the notes', () => {
  const { entries } = importCsv(
    'url,username,password,httpRealm,formActionOrigin,guid,timeCreated,timeLastUsed,timePasswordChanged\n' +
      'https://a.example,me,pw,,https://a.example,{1},1,2,3\n',
  )
  expect(entries).toEqual([{ title: 'a.example', url: 'https://a.example', username: 'me', password: 'pw', notes: '' }])
})
