// The only things kept outside the vault: a timer setting, and the newest
// revision seen, which exposes a vault file swapped for an older copy.
export const LOCK_CHOICES = [1, 5, 15] as const

export const getLockMinutes = (): number => {
  const saved = Number(localStorage.getItem('tumbler.lockMinutes'))
  return (LOCK_CHOICES as readonly number[]).includes(saved) ? saved : 5
}
export const setLockMinutes = (minutes: number) => localStorage.setItem('tumbler.lockMinutes', String(minutes))

const revKey = (vaultId: string) => `tumbler.rev.${vaultId}`
export const lastSeenRev = (vaultId: string) => Number(localStorage.getItem(revKey(vaultId)) ?? 0)
export const rememberRev = (vaultId: string, rev: number) => localStorage.setItem(revKey(vaultId), String(rev))
