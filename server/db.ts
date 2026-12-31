import { chmodSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { type CommitBody, type KdfParams, MAX_ITEM_BYTES, MAX_ITEMS, type Sealed, type SealedItem, type Snapshot } from '../shared/protocol.ts'

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS vault (
    id             INTEGER PRIMARY KEY CHECK (id = 1),
    vault_id       TEXT NOT NULL,
    format         INTEGER NOT NULL,
    kdf            TEXT NOT NULL,
    verifier       BLOB NOT NULL,
    wrapped_nonce  BLOB NOT NULL,
    wrapped_ct     BLOB NOT NULL,
    rev            INTEGER NOT NULL,
    manifest_nonce BLOB NOT NULL,
    manifest_ct    BLOB NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS items (
    id    TEXT PRIMARY KEY,
    rev   INTEGER NOT NULL,
    nonce BLOB NOT NULL,
    ct    BLOB NOT NULL
  ) STRICT;
`

interface VaultRow {
  vault_id: string
  format: 1
  kdf: string
  verifier: Uint8Array
  wrapped_nonce: Uint8Array
  wrapped_ct: Uint8Array
  rev: number
  manifest_nonce: Uint8Array
  manifest_ct: Uint8Array
}
interface ItemRow {
  id: string
  rev: number
  nonce: Uint8Array
  ct: Uint8Array
}

const blob = (b64: string) => Buffer.from(b64, 'base64')
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')
const sealed = (nonce: Uint8Array, ct: Uint8Array): Sealed => ({ nonce: b64(nonce), ct: b64(ct) })

/** Saving this would make a vault too big to open or restore again. */
export class VaultFullError extends Error {}

/** Plain storage. It cannot decrypt anything, and never holds a key that could. */
export class VaultStore {
  readonly #db: DatabaseSync
  readonly path: string

  constructor(path: string) {
    this.path = path
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    const isNew = !existsSync(path)
    this.#db = new DatabaseSync(path)
    // secure_delete zeroes freed pages, and without a WAL file no older copy of
    // a row is left beside the database.
    this.#db.exec('PRAGMA journal_mode = DELETE; PRAGMA secure_delete = ON; PRAGMA synchronous = FULL;')
    this.#db.exec(SCHEMA)
    if (isNew) chmodSync(path, 0o600)
  }

  close() {
    this.#db.close()
  }

  rawFile(): Buffer {
    return readFileSync(this.path)
  }

  #row() {
    return this.#db.prepare('SELECT * FROM vault WHERE id = 1').get() as VaultRow | undefined
  }

  info(): { vaultId: string; kdf: KdfParams; verifier: Uint8Array } | undefined {
    const row = this.#row()
    return row && { vaultId: row.vault_id, kdf: JSON.parse(row.kdf), verifier: row.verifier }
  }

  snapshot(): Snapshot {
    const v = this.#row()
    if (!v) throw new Error('There is no vault')
    const items = this.#db.prepare('SELECT * FROM items ORDER BY id').all() as unknown as ItemRow[]
    return {
      header: {
        format: v.format,
        vaultId: v.vault_id,
        kdf: JSON.parse(v.kdf),
        wrappedKey: sealed(v.wrapped_nonce, v.wrapped_ct),
      },
      rev: v.rev,
      manifest: sealed(v.manifest_nonce, v.manifest_ct),
      items: items.map((i) => ({ id: i.id, rev: i.rev, ...sealed(i.nonce, i.ct) })),
    }
  }

  /** Returns false when a vault is already there. */
  create(snapshot: Snapshot, verifier: Uint8Array): boolean {
    return this.#transaction(() => {
      if (this.#row()) return false
      this.#write(snapshot, verifier)
      return true
    })
  }

  /** Applies one encrypted change. Returns false if the vault moved on since baseRev. */
  commit({ baseRev, upserts, deletes, manifest }: CommitBody): boolean {
    return this.#transaction(() => {
      const { changes } = this.#db
        .prepare('UPDATE vault SET rev = rev + 1, manifest_nonce = ?, manifest_ct = ? WHERE id = 1 AND rev = ?')
        .run(blob(manifest.nonce), blob(manifest.ct), baseRev)
      if (Number(changes) === 0) return false
      const remove = this.#db.prepare('DELETE FROM items WHERE id = ?')
      for (const id of deletes) remove.run(id)
      this.#put(upserts)
      return true
    })
  }

  /** Replaces everything after a master password change. */
  rekey(baseRev: number, snapshot: Snapshot, verifier: Uint8Array): boolean {
    const done = this.#transaction(() => {
      if (this.#row()?.rev !== baseRev) return false
      this.#db.exec('DELETE FROM items; DELETE FROM vault;')
      this.#write(snapshot, verifier)
      return true
    })
    // The change is already saved, and secure_delete has wiped the old rows. This
    // only shrinks the file, so failing here must not look like a failed change.
    if (done)
      try {
        this.#db.exec('VACUUM')
      } catch (error) {
        console.error('The vault file could not be compacted:', error)
      }
    return done
  }

  #write({ header, rev, manifest, items }: Snapshot, verifier: Uint8Array) {
    this.#db
      .prepare('INSERT INTO vault VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(
        header.vaultId, header.format, JSON.stringify(header.kdf), verifier,
        blob(header.wrappedKey.nonce), blob(header.wrappedKey.ct),
        rev, blob(manifest.nonce), blob(manifest.ct),
      )
    this.#put(items)
  }

  #put(items: SealedItem[]) {
    const put = this.#db.prepare('INSERT OR REPLACE INTO items (id, rev, nonce, ct) VALUES (?, ?, ?, ?)')
    for (const i of items) put.run(i.id, i.rev, blob(i.nonce), blob(i.ct))
    if (!items.length) return // deleting must still work in a vault that is too big
    const { count, bytes } = this.#db.prepare('SELECT COUNT(*) AS count, SUM(LENGTH(ct)) AS bytes FROM items').get() as { count: number; bytes: number }
    if (count > MAX_ITEMS || bytes > MAX_ITEM_BYTES) throw new VaultFullError()
  }

  #transaction<T>(work: () => T): T {
    this.#db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      this.#db.exec('COMMIT')
      return result
    } catch (error) {
      this.#db.exec('ROLLBACK')
      throw error
    }
  }
}
