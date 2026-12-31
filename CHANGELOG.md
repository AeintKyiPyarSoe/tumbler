# Changelog

## 1.0.1 (31 December 2026)

Vaults and backups from 1.0.0 open as before.

**Fixed: lost data**

- After 15 minutes without saving, the next save sent you to the lock screen and dropped what you had typed. A page in use now stays signed in. If Tumbler was restarted meanwhile, it asks for your master password and keeps the form as it was.
- Editing an entry in one tab could bring back an old password that had been changed in another. Changes to different fields are now combined, and two changes to the same field are refused with an explanation.
- Importing from Bitwarden left out two-factor keys, custom fields and folders. They now go into the entry's notes, as does any other column Tumbler has no field for.

**Fixed: other problems**

- If the file could not be compacted after a master password change, Tumbler said nothing was saved although the new password was already in use.
- A vault could grow until it no longer opened, or until its password could not be changed and its backup could not be restored. Saving now stops at 20,000 entries or 64 MiB, which leaves room for all three.
- When an import skips entries, the message no longer tells you to delete the CSV straight away.

**Changed**

- Removing damaged entries asks first.
- Large vaults open and save faster.
- Refused requests carry the same security headers as every other response.

If you imported from Bitwarden with 1.0.0, check that you still have your two-factor keys and custom fields. Importing the file again brings them in, but adds second copies of the entries.

## 1.0.0 (31 December 2026)

First release, with `Tumbler.exe` for Windows.
