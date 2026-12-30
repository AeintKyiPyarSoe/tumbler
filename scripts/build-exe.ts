/**
 * Packs Tumbler into one program, with Node and the built page inside.
 *
 *   npm run build:exe                     on Windows, writes release/Tumbler.exe
 *   npm run build:exe -- path/to/node     packs another copy of the same Node version
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Data, NtExecutable, NtExecutableResource, Resource } from 'resedit'
import { build } from 'vite'
import pkg from '../package.json' with { type: 'json' }

const root = fileURLToPath(new URL('..', import.meta.url))
process.chdir(root)
const node = resolve(process.argv[2] ?? process.execPath)
const windows = node.endsWith('.exe')
const temp = 'build'
const output = join('release', windows ? 'Tumbler.exe' : 'tumbler')

/** Node's own icon and name would otherwise show in Explorer and Task Manager. */
function brand(from: string, to: string) {
  const exe = NtExecutable.from(readFileSync(from), { ignoreCert: true }) // the edit voids Node's signature
  const resources = NtExecutableResource.from(exe)
  const lang = 1033
  const codepage = 1200
  const icons = Data.IconFile.from(readFileSync('scripts/tumbler.ico')).icons.map((i) => i.data)
  for (const group of Resource.IconGroupEntry.fromEntries(resources.entries))
    Resource.IconGroupEntry.replaceIconsForResource(resources.entries, group.id, group.lang, icons)
  const version = Resource.VersionInfo.createEmpty()
  const [major = 0, minor = 0, patch = 0] = pkg.version.split('.').map(Number)
  version.setFileVersion(major, minor, patch, 0, lang)
  version.setProductVersion(major, minor, patch, 0, lang)
  version.setStringValues({ lang, codepage }, {
    ProductName: 'Tumbler',
    FileDescription: 'Tumbler password manager',
    OriginalFilename: 'Tumbler.exe',
    LegalCopyright: `Copyright ${pkg.author}. MIT License.`,
  })
  resources.entries = resources.entries.filter((e) => e.type !== 16) // 16 is RT_VERSION
  version.outputToResourceEntries(resources.entries)
  resources.outputResource(exe)
  writeFileSync(to, Buffer.from(exe.generate()))
}

/** Every licence that has to travel with the program. */
function licences(): string {
  const beside = [join(dirname(node), 'LICENSE'), join(dirname(node), '..', 'LICENSE')].find(existsSync)
  if (!beside) throw new Error(`No LICENSE file found near ${node}`)
  return [
    ['Tumbler', 'LICENSE'],
    ['Packages in the page', 'dist/licenses.md'],
    ['Packages in the server', `${temp}/server/licenses.md`],
    ['hash-wasm, in the page’s worker, which Vite’s list leaves out', 'node_modules/hash-wasm/LICENSE'],
    ['Node.js', beside],
  ]
    .map(([title, path]) => `${'='.repeat(78)}\n${title}\n${'='.repeat(78)}\n\n${readFileSync(path!, 'utf8').trim()}\n`)
    .join('\n')
}

for (const dir of [temp, 'release']) {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir)
}

const license = { fileName: 'licenses.md' }
await build({ build: { license } })
await build({
  configFile: false,
  publicDir: false,
  ssr: { noExternal: true },
  build: { ssr: 'server/exe.ts', outDir: `${temp}/server`, license, rolldownOptions: { output: { format: 'cjs', entryFileNames: 'exe.cjs' } } },
})
writeFileSync('release/THIRD-PARTY-LICENSES.txt', licences())
rmSync('dist/licenses.md')

if (windows) brand(node, `${temp}/node.exe`)
const pages = readdirSync('dist', { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
const paths = pages.map((f) => join(f.parentPath, f.name).replaceAll('\\', '/'))
writeFileSync(
  `${temp}/sea.json`,
  JSON.stringify({
    main: `${temp}/server/exe.cjs`,
    executable: windows ? `${temp}/node.exe` : node,
    output,
    disableExperimentalSEAWarning: true,
    execArgv: ['--disable-warning=ExperimentalWarning'],
    execArgvExtension: 'none', // NODE_OPTIONS must not be able to load code into Tumbler
    assets: Object.fromEntries(paths.map((path) => [path.slice('dist'.length), path])),
  }),
)
execFileSync(process.execPath, ['--build-sea', `${temp}/sea.json`], { stdio: 'inherit' })
console.log(`\nWrote ${output}`)
