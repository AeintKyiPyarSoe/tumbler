export const CLEAR_AFTER_S = 30

let pending: { secret: string; timer: number } | undefined

async function clear() {
  if (!pending) return
  const { secret, timer } = pending
  try {
    // Leave the clipboard alone if we can see that something else is on it.
    const { state } = await navigator.permissions.query({ name: 'clipboard-read' as PermissionName })
    if (state !== 'granted' || (await navigator.clipboard.readText()) === secret) await navigator.clipboard.writeText('')
    clearTimeout(timer)
    pending = undefined
  } catch {
    // Browsers refuse while the window is in the background, so finish on return.
    window.addEventListener('focus', () => void clear(), { once: true })
  }
}

export async function copySecret(secret: string) {
  await navigator.clipboard.writeText(secret)
  clearTimeout(pending?.timer)
  pending = { secret, timer: window.setTimeout(() => void clear(), CLEAR_AFTER_S * 1000) }
}

export { clear as clearClipboard }
