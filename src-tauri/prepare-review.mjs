// Stage only the runtime used by the installed Windows app. Plain cargo tests
// and frontend-only builds do not require a local Node installation at runtime.
import { readdirSync, existsSync, mkdirSync, copyFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

if (process.platform === 'win32') {
  const target = fileURLToPath(new URL('./review/runtime/', import.meta.url))
  const core = dirname(createRequire(import.meta.url).resolve('playwright-core/package.json'))
  const node = process.execPath
  mkdirSync(target, { recursive: true })
  copyFileSync(node, join(target, 'node.exe'))
  const license = join(dirname(node), 'LICENSE')
  if (existsSync(license)) copyFileSync(license, join(target, 'NODE-LICENSE'))
  const dest = join(target, 'playwright-core')
  rmSync(dest, { recursive: true, force: true })
  for (const file of readdirSync(core, { recursive: true, withFileTypes: true })) {
    const relative = (file.parentPath ?? file.path).slice(core.length)
    if (!file.isFile()) continue
    mkdirSync(join(dest, relative), { recursive: true })
    copyFileSync(join(core, relative, file.name), join(dest, relative, file.name))
  }
  createRequire(import.meta.url)(dest)
}
