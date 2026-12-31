import { builtinEnvironments, type Environment } from 'vitest/runtime'

const dom = builtinEnvironments['happy-dom']

/** A stand-in browser page, for tests that also run the real server, which needs Node's own modules and requests. */
export default {
  ...dom,
  name: 'page',
  viteEnvironment: 'ssr',
  async setup(global, options) {
    const { Request, Response, Headers, FormData, Blob, AbortController, AbortSignal, ReadableStream } = globalThis
    const page = await dom.setup(global, options)
    Object.assign(global, { Request, Response, Headers, FormData, Blob, AbortController, AbortSignal, ReadableStream })
    return page
  },
} satisfies Environment
