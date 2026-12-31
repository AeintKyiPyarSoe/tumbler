import { ApiError } from '../vault/api.ts'
import { EditConflictError, IntegrityError, WrongPasswordError } from '../vault/vault.ts'

export function explain(error: unknown): string {
  if (error instanceof WrongPasswordError) return 'That isn’t the master password. Check caps lock and try again.'
  if (error instanceof IntegrityError || error instanceof EditConflictError) return error.message
  if (error instanceof ApiError) {
    if (error.code === 'too_many_attempts') return `Too many tries. Wait ${error.retryAfter} s, then try again.`
    if (error.code === 'vault_full') return 'That is more than one vault can hold, so nothing was saved.'
    if (error.code === 'locked') return 'Tumbler signed this page out. Lock it, then unlock it again.'
    if (error.code === 'offline') return 'Tumbler has stopped. Start it again.'
    if (error.code === 'already_exists') return 'A vault already exists here. Reload the page to unlock it.'
    if (error.code === 'conflict') return 'Another tab keeps changing the vault. Try again.'
  }
  console.error(error)
  return error instanceof Error && !(error instanceof ApiError) ? error.message : 'Something went wrong, and nothing was saved.'
}
