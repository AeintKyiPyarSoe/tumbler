# Tumbler

A zero-knowledge password manager that keeps its vault on your own machine.

[![Windows program workflow status](https://github.com/AeintKyiPyarSoe/tumbler/actions/workflows/windows.yml/badge.svg?branch=main)](https://github.com/AeintKyiPyarSoe/tumbler/actions/workflows/windows.yml)
[![Latest release](https://img.shields.io/github/v/release/AeintKyiPyarSoe/tumbler?color=2340c8)](https://github.com/AeintKyiPyarSoe/tumbler/releases/latest)
[![License](https://img.shields.io/github/license/AeintKyiPyarSoe/tumbler?color=2340c8)](LICENSE)
[![Node version needed](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2FAeintKyiPyarSoe%2Ftumbler%2Fmain%2Fpackage.json&query=%24.engines.node&label=node&color=2340c8)](#from-source)
[![Runs on Windows 10 and 11](https://img.shields.io/badge/Windows-10%20%7C%2011-2340c8)](#on-windows)

[![The server knows nothing readable](docs/badges/zero-knowledge.svg)](#how-the-keys-work)
[![Key made with Argon2id, 64 MiB](docs/badges/argon2id.svg)](#how-the-keys-work)
[![Vault encrypted with AES-256-GCM](docs/badges/aes-256-gcm.svg)](#how-the-keys-work)

The browser page does all the encryption. The local server stores the result in SQLite and never receives your master password, any key that opens the vault, or a single readable name, username or note. If someone copies the database, they get ciphertext and a slow guessing game.

> [!WARNING]
> This is a portfolio project and has not had an independent security audit. Keep that in mind before trusting it with your only copy of anything. There is no way to recover a forgotten master password.

![The lock screen: a row of lock pins above the master password field](docs/lock.png)

## Run it

### On Windows

Download **Tumbler.exe** from the [latest release](https://github.com/AeintKyiPyarSoe/tumbler/releases/latest) and open it. There is nothing to install. A small window shows that Tumbler is running, and the page opens in your browser. Keep that window open while you use Tumbler, and close it to stop.

It needs 64-bit Windows 10 or 11. The program is not code-signed, so Windows may say it protected your PC: choose **More info**, then **Run anyway**. To check the download first, run `Get-FileHash Tumbler.exe` in PowerShell and compare the result with the SHA-256 on the release page.

### From source

Needs [Node](https://nodejs.org) 22.13 or newer.

```sh
git clone https://github.com/AeintKyiPyarSoe/tumbler.git
cd tumbler
npm install
npm start
```

Then open <http://127.0.0.1:4477> and choose a master password. Node may print a warning that SQLite is experimental, which is expected.

Both ways save the vault in `.tumbler/vault.db` in your home folder. To use another file, run `npm start -- path/to/other.db` or `Tumbler.exe path\to\other.db`, or set `TUMBLER_DB`. To use another port, set `TUMBLER_PORT`.

## What it does

- Stores logins and notes, with search, a password and passphrase generator, and CSV import from Chrome, Edge, Firefox and Bitwarden (two-factor keys and custom fields go into the notes)
- **Checkup** finds weak, reused and old passwords, without sending anything anywhere
- **Thief's view** reads the real vault file from disk, searches it for your secrets, and lets you try to guess the master password offline
- Keeps edits from several tabs together, and refuses a save that would overwrite another tab's change
- Locks after 1, 5 or 15 idle minutes, and clears copied passwords from the clipboard ([with limits](#what-it-does-not-protect-against))
- Saves encrypted backups that open only with the master password they were made under

![A saved login, with digits and symbols of its password in different colours](docs/passwords.png)

![Thief's view: raw bytes of the vault file, and a search that found none of the saved secrets](docs/thief.png)

One vault holds up to 20,000 entries, or 64 MiB of encrypted entries.

### Restoring a backup

Stop Tumbler, move the vault file somewhere else, start again and choose **I have a backup**. A backup is restored whole or not at all.

## How the keys work

```mermaid
flowchart LR
  M[Master password] -->|"Argon2id<br/>64 MiB, 3 passes, random salt"| R[Root key]
  R -->|HKDF 'kek'| K[Key-encryption key]
  R -->|HKDF 'auth'| A[Auth key]
  K -->|unwraps| V[Random vault key]
  V -->|AES-256-GCM| E[Entries and manifest]
  A -->|sent to| S[Server]
  S -->|stores only| H[SHA-256 of auth key]
```

**Signing in without storing the password.** Argon2id turns the master password into a root key, and HKDF splits that into two independent keys. One opens the vault and stays in the page. The other is sent to the server, which stores only its SHA-256. The stored hash cannot be used to sign in, and the auth key cannot be turned into the encryption key.

**Encrypting entries.** Each entry is sealed on its own with AES-256-GCM and a fresh random nonce. Entries are padded to 256-byte steps, so size does not give away password length.

**Catching tampering.** Each ciphertext is bound to its vault, entry and revision. An encrypted manifest lists every entry and its current revision. Flipping a bit, swapping two rows, deleting or adding a row, or putting back an old version of an entry is detected on unlock, and the untouched entries still open. If the manifest or the wrapped vault key itself was altered, the vault refuses to open, so keep a backup.

**Changing the master password** makes a new vault key and encrypts everything again. The old ciphertext is overwritten in the file.

## Threat model

| Attack | Result |
|---|---|
| Database or backup file is stolen | Only ciphertext. Each guess costs one full Argon2id run |
| Stolen hash is replayed to sign in | Refused: the server needs the value before hashing |
| Entries in the database are edited | Detected on unlock, entry by entry |
| Manifest or wrapped key is edited | The vault refuses to open |
| Argon2id cost is lowered in the database, to make the next sign-in easy to crack | Refused before the password is used |
| Whole vault file is swapped for an older copy | Warning, based on the last revision this browser saw |
| Another website calls the local server | Blocked by Host and Origin checks, JSON-only requests, and a token that is not a cookie |
| Script injected into the page | Blocked by a strict Content Security Policy and Trusted Types |
| Repeated guesses through the server | Slowed after five tries, down to one a minute |

### What it does not protect against

- **Malware on your computer while the vault is open.** It can read the screen, the keyboard and the browser's memory. No password manager can prevent this.
- **A weak master password.** Tumbler refuses easy ones, but a stolen file can be guessed at forever, so length matters.
- **A changed copy of Tumbler itself.** Someone who can edit the program files can make it leak your password.
- **Another program posing as Tumbler.** While Tumbler is not running, other software on your computer could use its port and show a fake lock screen.
- **The clipboard while you are in another window.** Copied text is cleared after 30 seconds, but browsers allow that only while Tumbler's window has focus. Otherwise it is cleared when you come back, and if Tumbler locks itself before then, it is not cleared at all.
- **Copies outside its reach.** Windows clipboard history (Win+V), if turned on, keeps what you copy. SSD wear levelling and file backups may keep old versions of the vault file.
- **Strings in memory.** JavaScript cannot wipe them on demand. Locking reloads the page, so the browser discards them.
- **What the file shows without a key:** how many entries there are, their approximate sizes, and how many times the vault was saved.

Found a hole? See [SECURITY.md](SECURITY.md).

## Layout

```
shared/protocol.ts    Everything the browser and server say to each other
src/crypto/           Argon2id, key hierarchy, AES-256-GCM sealing
src/vault/            The unlocked vault: saving, conflicts, tamper checks, backups
src/lib/              Generator, strength, CSV import, clipboard, file scan
src/ui/               React interface
server/               Local server, sessions, SQLite storage
scripts/              Packs and checks Tumbler.exe
tests/                Theft and tampering, crypto vectors, server, vault, interface, helpers
```

Main choices:

- **Argon2id settings** are RFC 9106's second recommended option. Their memory and passes are also the minimum the app accepts. The implementation is checked against the reference test vector.
- **AES-256-GCM** comes from the browser's own Web Crypto, with keys marked non-extractable. Argon2id is WebAssembly (`hash-wasm`), because Web Crypto does not offer it, and runs in a worker that is discarded after each use.
- **SQLite** is the version built into Node, so nothing native has to be compiled.
- **Atkinson Hyperlegible** is the typeface, because it is drawn to keep 0/O and 1/l/I apart.

## Development

`npm start` builds the page and serves it. To work on the code with live reload, run these in two terminals and open <http://localhost:5177>:

```sh
npm run dev:server -- demo.db
npm run dev
```

Name a throwaway file as above, or the dev server opens your real vault. Before sending a change, run `npm run typecheck` and `npm test`. The tests use temporary vaults and never touch yours. The interface tests run the real page against a real server, in a stand-in browser.

`npm run build:exe` packs `release/Tumbler.exe` on Windows with Node 26, and `npm run check:exe` tries it on a throwaway vault. GitHub Actions does both on every push, and publishes a release when a `v*` tag matches the version in `package.json`. What changed in each version is in the [changelog](CHANGELOG.md).

Bug reports and pull requests are welcome. If a change affects what an attacker can do, please update the threat model and add a test for it.

## License

[MIT](LICENSE). Tumbler's dependencies keep their own licenses. The Atkinson Hyperlegible fonts, installed from npm, are under the SIL Open Font License 1.1.
