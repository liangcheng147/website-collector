import { readFileSync, copyFileSync, writeFileSync } from 'node:fs'
const read = (f) => JSON.parse(readFileSync(f, 'utf8'))
const manifest = read('manifest.json')
manifest.version = read('package.json').version
writeFileSync('dist/manifest.json', JSON.stringify(manifest, null, 2))
for (const size of [32, 128])
  copyFileSync('../src-tauri/icons/' + size + 'x' + size + '.png', 'dist/' + size + '.png')
for (const pkg of ['lucide-vue-next', 'vue'])
  copyFileSync('node_modules/' + pkg + '/LICENSE', 'dist/' + pkg + '-LICENSE.txt')
