import { zipSync, unzipSync } from 'fflate'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
const files = {}
for (const item of readdirSync('dist', { recursive: true, withFileTypes: true })) {
  if (!item.isFile()) continue
  const name = item.parentPath.replaceAll('\\', '/').slice(4) + '/' + item.name
  if (!/\.(html|js|css|json|png|txt)$/.test(name)) throw Error('意外的文件 ' + name)
  files[name.slice(1)] = readFileSync('dist' + name)
}
const output = zipSync(files)
const unpacked = unzipSync(output)
const manifest = JSON.parse(new TextDecoder().decode(unpacked['manifest.json']))
for (const key of [
  manifest.action.default_popup,
  manifest.background.service_worker,
  ...Object.values(manifest.icons),
]) {
  if (!unpacked[key]) throw Error('缺少 ' + key)
}
const path = 'guiji-connect-v' + manifest.version + '.zip'
writeFileSync(path, output)
console.log('ZIP verified', path)
