import test from 'node:test'
import assert from 'node:assert/strict'
import { verifyPackage } from '../tools/package.mjs'

const text = (value) => new TextEncoder().encode(value)
const manifest = {
  manifest_version: 3,
  version: '0.1.0',
  action: { default_popup: 'index.html' },
  background: { service_worker: 'worker.js' },
  icons: { 32: '32.png', 128: '128.png' },
}

function packageFiles(extra = {}) {
  return {
    'manifest.json': text(JSON.stringify(manifest)),
    'index.html': text('<!doctype html><script src="popup.js"></script>'),
    'popup.js': text('console.log(1)'),
    'worker.js': text('console.log(2)'),
    '32.png': new Uint8Array([1]),
    '128.png': new Uint8Array([2]),
    'assets/api.js': text('export {}'),
    'assets/popup.css': text('body{}'),
    'vue-LICENSE.txt': text('MIT'),
    'lucide-vue-next-LICENSE.txt': text('ISC'),
    ...extra,
  }
}

test('发布包只包含根清单与受控静态资源', () => {
  assert.deepEqual(verifyPackage(packageFiles(), '0.1.0'), Object.keys(packageFiles()).sort())
})

test('ZIP 根目录必须直接包含 manifest.json', () => {
  const files = packageFiles()
  delete files['manifest.json']
  assert.throws(() => verifyPackage(files, '0.1.0'), /缺少 manifest\.json/)
  assert.throws(
    () => verifyPackage(packageFiles({ 'bundle/manifest.json': text(JSON.stringify(manifest)) }), '0.1.0'),
    /非发布/,
  )
})

test('拒绝源码映射、开发配置、密钥和依赖目录', () => {
  for (const name of [
    'popup.js.map',
    'assets/api.js.map',
    'node_modules/vue/index.js',
    'dev-config.json',
    'tests/mock.json',
    'dev-key.pem',
    'src/worker.ts',
    '../escape.js',
    'assets/../popup.js',
  ]) {
    assert.throws(
      () => verifyPackage(packageFiles({ [name]: text('x') }), '0.1.0'),
      /非发布/,
      name,
    )
  }
})

test('拒绝仍引用源码映射的脚本', () => {
  assert.throws(
    () => verifyPackage(packageFiles({ 'popup.js': text('//# sourceMappingURL=popup.js.map') }), '0.1.0'),
    /源码映射/,
  )
})

test('清单引用的入口和图标必须存在', () => {
  const files = packageFiles()
  delete files['worker.js']
  assert.throws(() => verifyPackage(files, '0.1.0'), /缺少 worker\.js/)
})

test('清单版本与扩展版本及 MV3 一致', () => {
  assert.throws(() => verifyPackage(packageFiles(), '0.2.0'), /版本不一致/)
  const old = packageFiles({
    'manifest.json': text(JSON.stringify({ ...manifest, manifest_version: 2 })),
  })
  assert.throws(() => verifyPackage(old, '0.1.0'), /Manifest V3/)
})
