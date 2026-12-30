import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { getAsset, getAssetKeys } from 'node:sea'
import { asset, run } from './run.ts'

/** Entry point of Tumbler.exe. The page is packed inside the program, under its URL paths. */

/** Double-clicking gives Tumbler its own window, which would close before the message could be read. */
function stop(message: string) {
  console.error(`\n  ${message}\n`)
  process.exitCode = 1
  if (!process.stdin.isTTY) process.exit()
  console.error('  Press Enter to close this window.')
  process.stdin.once('data', () => process.exit())
}

function openBrowser(url: string) {
  if (process.platform !== 'win32') return
  // Full path, so a rundll32.exe left beside a vault file is never run instead.
  const rundll32 = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'rundll32.exe')
  spawn(rundll32, ['url.dll,FileProtocolHandler', url], { stdio: 'ignore' }).on('error', () => console.log(`  Open ${url} in your browser.\n`))
}

try {
  run({
    assets: new Map(getAssetKeys().map((path) => [path, asset(path, new Uint8Array(getAsset(path)))])),
    onReady: (url) => {
      console.log('  Keep this window open while you use Tumbler. Closing it stops Tumbler.\n')
      openBrowser(url)
    },
    // The page on a busy port is not opened: it may belong to a program posing as Tumbler.
    onError: (error, port) =>
      stop(
        error.code === 'EADDRINUSE'
          ? `Port ${port} is already in use. If Tumbler is open in another window, use that one.`
          : `Tumbler could not start: ${error.message}`,
      ),
  })
} catch (error) {
  stop(`Tumbler could not open the vault file: ${error instanceof Error ? error.message : error}`)
}
