import { zipSync, unzipSync } from 'fflate'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { verifyPackage } from './package.mjs'

const files = {}
for (const item of readdirSync('dist', { recursive: true, withFileTypes: true })) {
  if (!item.isFile()) continue
  const name = item.parentPath.replaceAll('\\', '/').slice(4) + '/' + item.name
  files[name.slice(1)] = readFileSync('dist' + name)
}
const version = JSON.parse(readFileSync('package.json', 'utf8')).version
const output = zipSync(files)
verifyPackage(unzipSync(output), version)
const path = 'guiji-connect-v' + version + '.zip'
writeFileSync(path, output)
console.log('ZIP verified', path)
