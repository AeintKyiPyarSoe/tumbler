import type { KdfParams } from '../../shared/protocol.ts'
import { argon2 } from './argon2.ts'
import type { Bytes } from './bytes.ts'

const post = self.postMessage as (message: unknown, transfer?: Transferable[]) => void

self.onmessage = async (event: MessageEvent<{ password: Bytes; params: KdfParams }>) => {
  try {
    const key = await argon2(event.data.password, event.data.params)
    post({ key }, [key.buffer])
  } catch (error) {
    post({ error: String(error) })
  }
}
