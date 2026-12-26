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
const REQUIRED = ['manifest.json', 'index.html', 'popup.js', 'worker.js', '32.png', '128.png', 'vue-LICENSE.txt', 'lucide-vue-next-LICENSE.txt']
const decoder = new TextDecoder()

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
  for (const name of REQUIRED) if (!Object.hasOwn(files, name)) throw Error('ZIP 缺少 ' + name)
  const manifest = JSON.parse(decoder.decode(files['manifest.json']))
  if (manifest.manifest_version !== 3) throw Error('清单必须使用 Manifest V3')
  if (manifest.version !== expectedVersion) throw Error('清单与扩展版本不一致')
  for (const name of [
    manifest.action?.default_popup,
    manifest.background?.service_worker,
    ...Object.values(manifest.icons ?? {}),
  ]) {
    if (typeof name !== 'string' || !Object.hasOwn(files, name)) throw Error('ZIP 缺少 ' + name)
  }
  return names
}
