# Security

Tumbler is a portfolio project. It has not had an independent security audit, and fixes come on a best-effort basis for the latest version on `main`.

## Reporting a problem

Please do not open a public issue for something that could expose a vault. Use **Report a vulnerability** on this repository's [Security tab](https://github.com/AeintKyiPyarSoe/tumbler/security) instead, which is visible only to the maintainer.

It helps to include:

- what an attacker needs to start with, such as a copy of the file or a page open in the same browser
- the steps, or a failing test
- the commit you tested

Never send a real vault, backup or master password. Make a throwaway vault to show the problem: `npm start -- demo.db`.

## What counts

Anything that breaks a claim in the README's [threat model](README.md#threat-model) counts. The limits listed under [What it does not protect against](README.md#what-it-does-not-protect-against) are known, though ideas for narrowing them are welcome as ordinary issues.
