// Run from extension/ after npm run pack and cargo test --locked.
import { chromium } from 'playwright'
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join, dirname } from 'node:path'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { unzipSync } from 'fflate'
import assert from 'node:assert/strict'
import { verifyPackage } from '../tools/package.mjs'

const root = mkdtempSync(join(tmpdir(), 'guiji-extension-'))
const dir = join(root, 'extension')
const channel = process.env.GUIJI_CHANNEL || 'chromium'
const key = randomBytes(32).toString('hex')
const base = 'chrome-extension://chbejhkiooeadlagpbnibecoebbplcji/index.html'
let child, ctx
async function run() {
  const version = JSON.parse(readFileSync('package.json')).version
  const zip = unzipSync(readFileSync('guiji-connect-v' + version + '.zip'))
  verifyPackage(zip, version)
  for (const [path, data] of Object.entries(zip)) {
    assert(/^[a-zA-Z0-9_./-]+$/.test(path) && !path.includes('..') && !path.startsWith('/'))
    const file = join(dir, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, data)
  }
  ctx = await chromium.launchPersistentContext(join(root, 'profile'), {
    channel,
    headless: true,
    args: ['--disable-extensions-except=' + dir, '--load-extension=' + dir, '--no-first-run'],
  })
  ctx.setDefaultTimeout(8000)
  const errors = []
  ctx.on('weberror', (e) => errors.push(e.error().message))
  const worker =
    ctx.serviceWorkers().find((w) => w.url() === new URL('worker.js', base).href) ||
    (await ctx.waitForEvent('serviceworker', {
      predicate: (w) => w.url() === new URL('worker.js', base).href,
    }))
  console.log(channel, 'loaded', worker.url())
  const page = ctx.pages()[0]
  if (process.argv.includes('--load-only')) {
    await page.goto(base)
    await page.getByText('保存设置', { exact: true }).waitFor()
    assert.ok(await page.evaluate(() => document.styleSheets.length > 0))
    assert.equal(await worker.evaluate(() => chrome.runtime.onMessage.hasListeners()), true)
    assert.deepEqual(errors, [])
    return
  }
  if (!process.env.GUIJI_FIXTURE) throw Error('Set GUIJI_FIXTURE to the Rust lib test executable')
  child = spawn(
    process.env.GUIJI_FIXTURE,
    ['--ignored', '--exact', 'browser::tests::browser_fixture', '--nocapture'],
    {
      env: { ...process.env, GUIJI_FIXTURE_KEY: key },
      windowsHide: true,
    },
  )
  const port = await new Promise((accept, reject) => {
    const timer = setTimeout(() => reject(Error('fixture timeout')), 12000)
    child.once('error', reject)
    child.stdout.on('data', (s) => {
      const m = /GUIJI_PORT=(\d+)/.exec(String(s))
      if (m) {
        clearTimeout(timer)
        accept(+m[1])
      }
    })
  })
  const url = 'https://example.org/demo#one'
  async function popup(selection = '', entryUrl = url, entryTitle = '测试网站') {
    const capture = 'capture-' + randomBytes(10).toString('hex')
    await worker.evaluate(
      ({ capture, url, selection, title }) =>
        chrome.storage.session.set({
          [capture]: { entry: { url, title, selection }, expires: Date.now() + 60000 },
        }),
      { capture, url: entryUrl, selection, title: entryTitle },
    )
    const p = await ctx.newPage()
    await p.setViewportSize({ width: 380, height: 590 })
    await p.goto(base + '?capture=' + capture)
    return p
  }
  const snap = async (p, name) => {
    if (process.env.GUIJI_SHOTS) await p.screenshot({ path: resolve('../output/' + name + '.png') })
  }
  const first = await popup('初始选文')
  await first.fill('#port', String(port))
  await first.fill('#key', 'invalid')
  await first.getByText('测试连接').click()
  await first.getByText(/密钥无效/).waitFor()
  await first.fill('#key', key)
  await first.getByText('保存设置').click()
  await first.waitForSelector('#save')
  assert.equal(await first.inputValue('#note'), '初始选文')
  await first.getByLabel('连接设置').click()
  assert.equal(await first.isVisible('#name'), false)
  await first.getByLabel('返回').click()
  await first.waitForSelector('#name')
  await snap(first, 'browser-add')
  await first.click('#category')
  await first.getByText('新建分类').click()
  await first.fill('[placeholder="新建一级分类"]', '技术笔记')
  await first.getByText('确定', { exact: true }).click()
  await first.click('[aria-label="星标收藏"]')
  await first.fill('#tag', '学习')
  await first.press('#tag', 'Enter')
  await first.locator('.tags .chip').waitFor()
  await first.click('#save')
  await first.getByText('已收藏', { exact: true }).waitFor()
  await first.waitForEvent('close')
  const edit = await popup()
  await edit.emulateMedia({ colorScheme: 'dark' })
  await edit.getByText('保存修改').waitFor()
  assert.equal((await edit.textContent('#category')).trim(), '技术笔记')
  assert.equal(await edit.getAttribute('[aria-label="星标收藏"]', 'aria-pressed'), 'true')
  await edit.click('#tag')
  await edit.locator('.choices .chip').waitFor()
  await snap(edit, 'browser-edit')
  const stale = await popup()
  await stale.waitForSelector('#save')
  await edit.fill('#name', '更新名称')
  await edit.click('#save')
  await edit.waitForEvent('close')
  await stale.fill('#note', '保留输入')
  await stale.click('#save')
  await stale.getByText('重新核对', { exact: true }).waitFor()
  assert.equal(await stale.inputValue('#note'), '保留输入')
  stale.once('dialog', d => d.accept())
  await stale.getByText('重新核对', { exact: true }).click()
  await stale.waitForFunction(() => document.querySelector('#name').value === '更新名称')
  // Same endpoint and valid revision, but another popup has replaced the pairing.
  await worker.evaluate(async () => {
    const { connection } = await chrome.storage.local.get('connection')
    await chrome.storage.local.set({ connection: { ...connection, connectionId: crypto.randomUUID() } })
  })
  await stale.fill('#name', '旧窗口不得写入')
  await stale.click('#save')
  await stale.getByText(/其他窗口已修改连接设置/).waitFor()
  assert.equal(await stale.inputValue('#name'), '旧窗口不得写入')
  await stale.close()
  const latest = await popup()
  await latest.waitForSelector('#name')
  assert.equal(await latest.inputValue('#name'), '更新名称')
  // Use a loopback test page so a programmatically opened action has host
  // access without any simulated click or new permission in the manifest.
  const testUrl = 'http://127.0.0.1:' + port + '/test-article'
  await page.route(testUrl, route=>route.fulfill({contentType:'text/html',body:'<title>Toolbar test</title>'}))
  await page.goto(testUrl)
  await page.bringToFront()
  await worker.evaluate(()=>chrome.action.openPopup())
  await latest.waitForFunction(()=>{
    const [view] = chrome.extension.getViews({type:'popup'})
    return view?.document.querySelector('#name')?.value==='Toolbar test'
  })
  await latest.close()
  const restricted = await popup('', 'chrome://extensions/', '扩展管理')
  try {
    await restricted.locator('header .status', { hasText: '已连接' }).waitFor()
    await restricted.getByText('此页面无法收藏，请在普通 HTTP 或 HTTPS 网页中使用。').waitFor()
    assert.equal(await restricted.locator('#save').count(), 0)
    assert.equal(await restricted.getByText('重新连接', { exact: true }).count(), 0)
  } finally {
    await restricted.close()
  }
  assert.deepEqual(errors, [])
  console.log(channel, 'pairing, create, edit, conflicts passed', page.url())
}

try {
  await run()
} finally {
  child?.stdin.end('\n')
  await ctx?.close()
  rmSync(root, { recursive: true, force: true, maxRetries: 3 })
}
