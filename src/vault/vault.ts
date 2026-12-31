import { z } from 'zod'
import { KdfParams, type Sealed, type SealedItem, Snapshot, type VaultHeader } from '../../shared/protocol.ts'
import type { Argon2 } from '../crypto/argon2.ts'
import { createVaultKey, deriveKeys, newKdfParams, unwrapVaultKey } from '../crypto/keys.ts'
import { openJson, sealJson } from '../crypto/seal.ts'
import { type Api, ApiError } from './api.ts'
import { Entry, EntryFields } from './entry.ts'

/** The stored data does not match what this vault wrote. */
export class IntegrityError extends Error {}
export class WrongPasswordError extends Error {}
/** Another tab changed the same part of the same entry. */
export class EditConflictError extends Error {}

const FIELD_NAMES: Record<keyof EntryFields, string> = {
  title: 'name', username: 'username', password: 'password', url: 'website', notes: 'notes',
}

/** Puts one edit on top of whatever was saved since that edit began. */
function mergeEdit(base: EntryFields, mine: EntryFields, saved: EntryFields): EntryFields {
  const merged = { ...mine }
  for (const key of EntryFields.keyof().options) {
    if (mine[key] === base[key]) merged[key] = saved[key]
    else if (saved[key] !== base[key] && saved[key] !== mine[key])
      throw new EditConflictError(`The ${FIELD_NAMES[key]} was also changed in another tab, so nothing was saved. Copy what you need from here, then cancel to see the other version.`)
  }
  return merged
}

/** The encrypted table of contents: which entries exist, and at which revision. */
const Manifest = z.object({ items: z.record(z.uuid(), z.number()) })
type Revisions = Record<string, number>

export interface Damage {
  id: string
  kind: 'missing' | 'altered' | 'unexpected'
}

interface Contents {
  vaultKey: CryptoKey
  header: VaultHeader
  rev: number
  revisions: Revisions
  entries: Map<string, Entry>
  damage: Damage[]
}

const itemContext = (vaultId: string, id: string, rev: number) => ['item', vaultId, id, rev]
const manifestContext = (vaultId: string, rev: number) => ['manifest', vaultId, rev]

const sealItem = async (key: CryptoKey, vaultId: string, rev: number, entry: Entry): Promise<SealedItem> => ({
  id: entry.id,
  rev,
  ...(await sealJson(key, entry, itemContext(vaultId, entry.id, rev))),
})
const sealManifest = (key: CryptoKey, vaultId: string, rev: number, items: Revisions): Promise<Sealed> =>
  sealJson(key, { items }, manifestContext(vaultId, rev))

function parseSnapshot(data: unknown): Snapshot {
  const parsed = Snapshot.safeParse(data)
  if (!parsed.success) throw new IntegrityError('The vault file is not in a form this app wrote.')
  return parsed.data
}

/** Decrypts a snapshot and checks every row against the encrypted manifest. */
async function openSnapshot(vaultKey: CryptoKey, { header, rev, manifest, items }: Snapshot): Promise<Contents> {
  const revisions = await openJson(vaultKey, manifest, manifestContext(header.vaultId, rev))
    .then((m) => Manifest.parse(m).items)
    .catch(() => {
      throw new IntegrityError('The vault’s table of contents was altered, so nothing in it can be trusted.')
    })

  const entries = new Map<string, Entry>()
  const damage: Damage[] = []
  await Promise.all(
    items.map(async (item) => {
      const expected = revisions[item.id]
      if (expected === undefined) {
        damage.push({ id: item.id, kind: 'unexpected' })
        return
      }
      try {
        // The revision comes from the manifest, so an old copy of a row fails here.
        const entry = Entry.parse(await openJson(vaultKey, item, itemContext(header.vaultId, item.id, expected)))
        entries.set(item.id, entry)
      } catch {
        damage.push({ id: item.id, kind: 'altered' })
      }
    }),
  )
  const present = new Set(items.map((i) => i.id))
  for (const id of Object.keys(revisions)) if (!present.has(id)) damage.push({ id, kind: 'missing' })
  return { vaultKey, header, rev, revisions, entries, damage }
}

async function buildSnapshot(vaultKey: CryptoKey, header: VaultHeader, rev: number, entries: Entry[]): Promise<Snapshot> {
  return {
    header,
    rev,
    manifest: await sealManifest(vaultKey, header.vaultId, rev, Object.fromEntries(entries.map((e) => [e.id, rev]))),
    items: await Promise.all(entries.map((e) => sealItem(vaultKey, header.vaultId, rev, e))),
  }
}

/** An unlocked vault. Drop it, and the key and the plaintext go with it. */
export class Vault {
  #contents: Contents
  #queue: Promise<unknown> = Promise.resolve()

  private constructor(readonly api: Api, readonly argon2: Argon2, contents: Contents) {
    this.#contents = contents
  }

  static async create(password: string, api: Api, argon2: Argon2): Promise<Vault> {
    const kdf = newKdfParams()
    const { kek, authKey } = await deriveKeys(password, kdf, argon2)
    const { vaultKey, header } = await createVaultKey(kek, crypto.randomUUID(), kdf)
    const snapshot = await buildSnapshot(vaultKey, header, 1, [])
    await api.create(authKey, snapshot)
    return new Vault(api, argon2, await openSnapshot(vaultKey, snapshot))
  }

  static async unlock(password: string, api: Api, argon2: Argon2): Promise<Vault> {
    return new Vault(api, argon2, await Vault.#signIn(password, api, argon2))
  }

  /** Signs in again after the server ended the session, keeping this page and what is typed in it. */
  signInAgain(password: string): Promise<void> {
    return this.#enqueue(async () => {
      const contents = await Vault.#signIn(password, this.api, this.argon2)
      if (contents.header.vaultId !== this.header.vaultId) throw new IntegrityError('A different vault is open now. Lock this page and start again.')
      if (contents.rev < this.rev) throw new IntegrityError('The vault file was replaced with an older copy.')
      this.#contents = contents
    })
  }

  static async #signIn(password: string, api: Api, argon2: Argon2): Promise<Contents> {
    const status = await api.status()
    if (!status.exists) throw new ApiError('not_found')
    // Checked before deriving: weakened settings must never see the password.
    const kdf = KdfParams.safeParse(status.kdf)
    if (!kdf.success) throw new IntegrityError('The vault’s key settings were weakened or altered. Your password was not used.')
    const { kek, authKey } = await deriveKeys(password, kdf.data, argon2)
    const snapshot = await api.unlock(authKey).catch((error) => {
      throw error instanceof ApiError && error.code === 'wrong_password' ? new WrongPasswordError() : error
    })
    const parsed = parseSnapshot(snapshot)
    const vaultKey = await unwrapVaultKey(kek, parsed.header).catch(() => {
      throw new IntegrityError('The password is right, but the vault’s stored key was altered.')
    })
    return openSnapshot(vaultKey, parsed)
  }

  /** Opens an encrypted backup and makes it this machine's vault. */
  static async restore(backup: string, password: string, api: Api, argon2: Argon2): Promise<Vault> {
    let json: unknown
    try {
      json = JSON.parse(backup)
    } catch {
      throw new IntegrityError('That file is not a Tumbler backup.')
    }
    const snapshot = parseSnapshot(json)
    const { kek, authKey } = await deriveKeys(password, snapshot.header.kdf, argon2)
    const vaultKey = await unwrapVaultKey(kek, snapshot.header).catch(() => {
      throw new WrongPasswordError()
    })
    const contents = await openSnapshot(vaultKey, snapshot)
    if (contents.damage.length) throw new IntegrityError('This backup is damaged, so it was not restored.')
    await api.create(authKey, snapshot)
    return new Vault(api, argon2, contents)
  }

  get entries(): Entry[] {
    return [...this.#contents.entries.values()].sort((a, b) => a.title.localeCompare(b.title))
  }
  get damage(): readonly Damage[] {
    return this.#contents.damage
  }
  get header(): VaultHeader {
    return this.#contents.header
  }
  get rev(): number {
    return this.#contents.rev
  }

  async add(...list: EntryFields[]): Promise<Entry[]> {
    const now = Date.now()
    const added = list.map((f) => ({ ...f, id: crypto.randomUUID(), createdAt: now, updatedAt: now, passwordChangedAt: now }))
    await this.#change(() => ({ upserts: added, deletes: [] }))
    return added
  }

  /** `base` is the entry as it was when editing began, to tell this edit from another tab's. */
  async update(id: string, edit: EntryFields, base: EntryFields | undefined = this.#contents.entries.get(id)): Promise<void> {
    const now = Date.now()
    await this.#change((entries) => {
      const old = entries.get(id)
      const fields = old && base ? mergeEdit(base, edit, old) : edit
      return {
        upserts: [{
          ...fields,
          id,
          createdAt: old?.createdAt ?? now,
          updatedAt: now,
          passwordChangedAt: old && old.password === fields.password ? old.passwordChangedAt : now,
        }],
        deletes: [],
      }
    })
  }

  async remove(id: string): Promise<void> {
    await this.#change(() => ({ upserts: [], deletes: [id] }))
  }

  async discardDamage(): Promise<void> {
    await this.#change(() => ({ upserts: [], deletes: this.#contents.damage.map((d) => d.id) }))
  }

  /**
   * Changes the master password, and the vault key with it. Everything is
   * encrypted again, so an old copy plus the old password opens nothing new.
   */
  changePassword(current: string, next: string): Promise<void> {
    return this.#enqueue(async () => {
      const { header, rev, entries, damage } = this.#contents
      if (damage.length) throw new IntegrityError('Remove the damaged entries first.')
      const { authKey: currentAuthKey } = await deriveKeys(current, header.kdf, this.argon2)
      const kdf = newKdfParams()
      const { kek, authKey } = await deriveKeys(next, kdf, this.argon2)
      const fresh = await createVaultKey(kek, header.vaultId, kdf)
      const snapshot = await buildSnapshot(fresh.vaultKey, fresh.header, rev + 1, [...entries.values()])
      await this.api.rekey({ baseRev: rev, currentAuthKey, authKey, snapshot }).catch((error) => {
        throw error instanceof ApiError && error.code === 'wrong_password' ? new WrongPasswordError() : error
      })
      this.#contents = await openSnapshot(fresh.vaultKey, snapshot)
    })
  }

  /** The backup is the stored ciphertext, readable only with the master password. */
  async backup(): Promise<string> {
    return JSON.stringify(parseSnapshot(await this.api.snapshot()))
  }

  /** Tries a password against the stored header, as a thief would: no server, no limits. */
  async tryAsThief(guess: string): Promise<boolean> {
    const { header } = this.#contents
    const { kek } = await deriveKeys(guess, header.kdf, this.argon2)
    return unwrapVaultKey(kek, header).then(() => true, () => false)
  }

  /** Runs writes one at a time, so each builds on the revision before it. */
  #enqueue<T>(work: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(work)
    this.#queue = run.catch(() => {})
    return run
  }

  #change(plan: (entries: ReadonlyMap<string, Entry>) => { upserts: Entry[]; deletes: string[] }): Promise<void> {
    return this.#enqueue(async () => {
      for (let attempt = 0; ; attempt++) {
        const { vaultKey, header, rev, revisions, entries, damage } = this.#contents
        const { upserts, deletes } = plan(entries)
        const nextRev = rev + 1
        const nextRevisions = { ...revisions }
        for (const id of deletes) delete nextRevisions[id]
        for (const e of upserts) nextRevisions[e.id] = nextRev
        try {
          await this.api.commit({
            baseRev: rev,
            upserts: await Promise.all(upserts.map((e) => sealItem(vaultKey, header.vaultId, nextRev, e))),
            deletes,
            manifest: await sealManifest(vaultKey, header.vaultId, nextRev, nextRevisions),
          })
        } catch (error) {
          // Another tab saved first: take its version, then apply this change on top.
          if (!(error instanceof ApiError) || error.code !== 'conflict' || attempt >= 3) throw error
          await this.#reload()
          continue
        }
        const nextEntries = new Map(entries)
        const touched = new Set([...deletes, ...upserts.map((e) => e.id)])
        for (const id of deletes) nextEntries.delete(id)
        for (const e of upserts) nextEntries.set(e.id, e)
        this.#contents = {
          vaultKey, header, rev: nextRev, revisions: nextRevisions, entries: nextEntries,
          damage: damage.filter((d) => !touched.has(d.id)),
        }
        return
      }
    })
  }

  async #reload() {
    const snapshot = parseSnapshot(await this.api.snapshot())
    if (snapshot.rev < this.#contents.rev) throw new IntegrityError('The vault file was replaced with an older copy.')
    this.#contents = await openSnapshot(this.#contents.vaultKey, snapshot)
  }
}
