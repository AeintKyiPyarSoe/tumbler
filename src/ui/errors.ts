import { ApiError } from '../vault/api.ts'
import { IntegrityError, WrongPasswordError } from '../vault/vault.ts'

export function explain(error: unknown): string {
  if (error instanceof WrongPasswordError) return 'That isn’t the master password. Check caps lock and try again.'
  if (error instanceof IntegrityError) return error.message
  if (error instanceof ApiError) {
    if (error.code === 'too_many_attempts') return `Too many tries. Wait ${error.retryAfter} s, then try again.`
    if (error.code === 'offline') return 'Tumbler’s server has stopped. Start it again with npm start.'
    if (error.code === 'already_exists') return 'A vault already exists here. Reload the page to unlock it.'
    if (error.code === 'conflict') return 'Another tab keeps changing the vault. Try again.'
  }
  console.error(error)
  return error instanceof Error && !(error instanceof ApiError) ? error.message : 'Something went wrong, and nothing was saved.'
}
