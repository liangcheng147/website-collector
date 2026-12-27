// Run from extension/ after npm run pack and cargo test --locked.
import { chromium } from 'playwright'
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join, dirname } from 'node:path'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { unzipSync } from 'fflate'
import assert from 'node:assert/strict'
import { openCapture } from '../src/capture.ts'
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
  // Call the same handler as the native menu in the real MV3 worker, using
  // only the already-authorized loopback test tab. Never interact with user tabs.
  const capture = async (title, selection = '') => {
    const tabId = await worker.evaluate(async url =>
      (await chrome.tabs.query({})).find(tab => tab.url === url)?.id, testUrl)
    assert.ok(tabId)
    await worker.evaluate(`(${openCapture.toString()})(${JSON.stringify({url:testUrl, title, selection})},${tabId},${JSON.stringify(testUrl)})`)
  }
  console.log('testing in-page panel')
  await capture('面板测试', '选中文字')
  const panel = page.frames().find(f => f.url().startsWith(base + '?capture='))
  assert.ok(panel, 'Expected a frame inside the article')
  await panel.waitForSelector('#name')
  assert.equal(await panel.inputValue('#note'), '选中文字')
  assert.equal(await page.evaluate(() => document.querySelector('iframe')), null)
  await panel.fill('#note','未保存备注')
  await panel.click('[aria-label="关闭收藏面板"]')
  await panel.getByText('取消',{exact:true}).click()
  assert.equal(await panel.inputValue('#note'),'未保存备注')
  await Promise.all([capture('另一个收藏'), panel.getByText('取消',{exact:true}).click()])
  assert.equal(await panel.inputValue('#note'),'未保存备注')
  console.log('draft preserved')
  await panel.fill('#tag','输入后直接保存')
  await panel.click('#save')
  await panel.getByText('已收藏',{exact:true}).waitFor()
  await page.waitForEvent('framedetached',{predicate:f=>f===panel})
  await capture('再次打开')
  const secondPanel = page.frames().find(f => f.url().startsWith(base + '?capture='))
  await secondPanel.waitForSelector('#name')
  await capture('新选文', '第二次调用')
  await secondPanel.waitForFunction(() => document.querySelector('#note')?.value.includes('第二次调用'))
  await Promise.all([
    page.waitForEvent('framedetached',{predicate:f=>f===secondPanel}),
    secondPanel.press('#name','Escape'),
  ])
  await page.setViewportSize({width: 280, height: 280})
  const [fallback] = await Promise.all([ctx.waitForEvent('page'), capture('小页面回退')])
  await fallback.waitForSelector('#name')
  assert.ok(fallback.url().includes('fallback=1'))
  await fallback.close()
  await page.setViewportSize({width: 1120, height: 740})
  const verify = await popup('', testUrl)
  await verify.getByLabel('移除 输入后直接保存').waitFor()
  assert.equal(await verify.inputValue('#note'),'未保存备注')
  await verify.close()
  await page.bringToFront()
  await worker.evaluate(()=>chrome.action.openPopup())
  await latest.waitForFunction(()=>{
    const [view] = chrome.extension.getViews({type:'popup'})
    return view?.document.querySelector('#name')?.value==='面板测试'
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
