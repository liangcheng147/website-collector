import { posix } from 'node:path'
import ts from 'typescript'

const ROOT_FILES = new Set([
  'manifest.json',
  'index.html',
  'popup.js',
  'worker.js',
  '32.png',
  '128.png',
  'vue-LICENSE.txt',
  'lucide-vue-next-LICENSE.txt',
])
const ASSET = /^assets\/[A-Za-z0-9_-]+\.(?:js|css)$/
const decoder = new TextDecoder()

// Check the generated Vite entry points, including imports only reachable from the worker.
function verifyDependencies(files) {
  const visited = new Set()
  function visit(from, ref) {
    const name = posix.join(posix.dirname(from), ref)
    if (/^(?:[a-z]+:|\/)|\\/i.test(ref) || name.startsWith('../')) throw Error('非法引用 ' + ref)
    if (!Object.hasOwn(files, name)) throw Error(from + ' 引用的 ZIP 资源缺少 ' + name)
    if (visited.has(name)) return
    visited.add(name)
    if (name.endsWith('.js')) {
      const { importedFiles } = ts.preProcessFile(decoder.decode(files[name]), true, true)
      for (const dep of importedFiles) visit(name, dep.fileName)
    }
  }
  const html = decoder.decode(files['index.html']).replace(/<!--[\s\S]*?-->/g, '')
  const scripts = [...html.matchAll(/<script\b[^>]*\ssrc=["']([^"']+)["']/gi)]
  if (!scripts.some(([, src]) => src === './popup.js' || src === 'popup.js')) throw Error('入口未加载 popup.js')
  for (const [, src] of scripts) visit('index.html', src)
  for (const [, href] of html.matchAll(/<link\b[^>]*\shref=["']([^"']+)["']/gi)) visit('index.html', href)
  if (![...visited].some(name => name.endsWith('.css'))) throw Error('入口缺少样式表')
  visit('index.html', 'worker.js')
  for (const name of Object.keys(files)) {
    if (ASSET.test(name) && !visited.has(name)) throw Error('ZIP 包含未引用资源 ' + name)
  }
}

export function verifyPackage(files, expectedVersion) {
  const names = Object.keys(files).sort()
  if (!Object.hasOwn(files, 'manifest.json')) throw Error('ZIP 根目录缺少 manifest.json')
  for (const name of names) {
    const safe = !name.includes('\\') && !name.startsWith('/') && name.split('/').every((part) => part && part !== '.' && part !== '..')
    if (!safe || (!ROOT_FILES.has(name) && !ASSET.test(name))) throw Error('ZIP 包含非发布路径 ' + name)
    if (/\.(?:js|css)$/.test(name) && /(?:#|@)\s*sourceMappingURL=/.test(decoder.decode(files[name]))) {
      throw Error('ZIP 包含源码映射引用 ' + name)
    }
  }
  for (const name of ROOT_FILES) if (!Object.hasOwn(files, name)) throw Error('ZIP 缺少 ' + name)
  const manifest = JSON.parse(decoder.decode(files['manifest.json']))
  if (manifest.manifest_version !== 3) throw Error('清单必须使用 Manifest V3')
  if (manifest.version !== expectedVersion) throw Error('清单与扩展版本不一致')
  if (manifest.action?.default_popup !== 'index.html' || manifest.background?.service_worker !== 'worker.js') {
    throw Error('清单入口与构建入口不一致')
  }
  for (const name of [
    manifest.action?.default_popup,
    manifest.background?.service_worker,
    ...Object.values(manifest.icons ?? {}),
  ]) {
    if (typeof name !== 'string' || !Object.hasOwn(files, name)) throw Error('ZIP 缺少 ' + name)
  }
  verifyDependencies(files)
  return names
}
