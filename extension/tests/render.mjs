// Actual Chrome/Edge engines with a stubbed extension API. Real MV3 + Rust is tested by smoke.mjs.
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

for (const channel of process.argv.includes('--chromium') ? ['chromium'] : ['chrome','msedge']) {
  const browser=await chromium.launch({channel, headless:true})
  try {
    for (const [width,colorScheme,scale] of [[380,'light',1],[340,'dark',1.25],[310,'light',1.5]]) {
      const ctx=await browser.newContext({viewport:{width,height:590},colorScheme,deviceScaleFactor:scale})
      const p=await ctx.newPage()
      p.setDefaultTimeout(6000)
      let ids = [0, 1]
      let revision = 0
      const lookups = []
      await ctx.route('**/*', async route=>{
        const u=new URL(route.request().url())
        if(u.hostname==='127.0.0.1'){
          if (u.pathname === '/v1/lookup') {
            lookups.push(u.port)
            if (u.port === '29123') {
              return route.fulfill({ status:503, headers:{'Access-Control-Allow-Origin':'*'} })
            }
          }
          const payload=u.pathname==='/v1/status'?{service:'guiji',version:1}:{
            scope:u.port,revision:String(revision),
            categories:[{id:'A',name:'课程资料',children:[{id:'B',name:'插图参考',children:[]}]}],
            tags:['设计','书单'],matches:ids.map(i=>({
              id:'site'+i,name:u.port === '29120' ? '参考'+i : '新库'+i,categoryId:'B',note:'内容'+i+'!'.repeat(revision),starred:false,tags:['非常长的标签'.repeat(10)]
            }))
          }
          return route.fulfill({json:payload,headers:{'Access-Control-Allow-Origin':'*'}})
        }
        const name=u.pathname.slice(1)
        if(u.hostname!=='test.invalid'||!/^([a-zA-Z0-9_-]+\/)?[a-zA-Z0-9_-]+\.(html|css|js)$/.test(name))return route.abort()
        const type=name.endsWith('css')?'text/css':name.endsWith('js')?'text/javascript':'text/html'
        await route.fulfill({body:readFileSync('dist/'+name),contentType:type+'; charset=utf-8'})
      })
      await p.addInitScript(()=>{
        const store = {connection:{port:29120,key:'fixture'}}
        Object.assign(window.chrome,{
          tabs:{query:async()=>[{title:'演示',url:'https://example.org/'}]},
          storage:{local:{get:async()=>store,set:async value=>Object.assign(store,value)}},
          runtime:{sendMessage:async msg=>{
            window.lastSave = msg.body
            return {error:409}
          }}
        })
      })
      await p.goto('https://test.invalid/index.html?window=preview')
      await p.getByLabel('选择已有记录').selectOption('1')
      assert.equal(await p.inputValue('#name'),'参考1')
      assert.equal(await p.inputValue('#note'),'内容1')
      await p.click('#category')
      await p.getByLabel('展开或折叠').click()
      await p.getByText('插图参考',{exact:true}).click()
      const menuBounds = await p.locator('main').evaluate(el=>el.scrollHeight)
      await p.fill('#tag','设')
      assert.equal(await p.locator('main').evaluate(el=>el.scrollHeight), menuBounds)
      await p.press('#tag','Enter')
      assert.equal(await p.getByLabel('移除 设',{exact:true}).count(),1)
      await p.fill('#tag','设')
      await p.press('#tag','Enter')
      assert.equal(await p.getByLabel('移除 设',{exact:true}).count(),1)
      await p.fill('#tag','新标签')
      await p.press('#tag','Enter')
      await p.locator('.tags .chip').last().waitFor()
      await p.fill('#note','回归测试')
      await p.fill('#tag','直接保存')
      await p.click('#save')
      await p.getByRole('alert').waitFor()
      assert.ok(await p.evaluate(()=>window.lastSave.tags.includes('直接保存')))
      assert.equal(await p.locator('footer .primary').innerText(),'重新核对')
      assert.equal(await p.inputValue('#note'),'回归测试')
      assert.equal(await p.locator('#app').evaluate(el=>el.scrollWidth===el.clientWidth),true)
      assert.equal(await p.locator('main').evaluate(el=>el.scrollWidth===el.clientWidth),true)
      assert.equal(await p.locator('footer').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight+1),true)
      if (width === 380) {
        const review = p.getByText('重新核对', {exact:true})
        const confirmReload = async () => {
          p.once('dialog', d => d.accept())
          await review.click()
          await p.locator('#save').waitFor()
        }
        revision++
        p.once('dialog', d => d.dismiss())
        await review.click()
        await p.waitForFunction(() => !document.querySelector('fieldset').disabled)
        assert.equal(await p.inputValue('#note'), '回归测试')
        await confirmReload()
        assert.equal(await p.inputValue('#name'), '参考1')
        await p.click('#save')
        await review.waitFor()
        assert.equal(await p.evaluate(() => window.lastSave.id), 'site1')
        ids = [1,0]
        revision++
        await confirmReload()
        assert.equal(await p.inputValue('#name'), '参考1')
        await p.click('#save')
        ids = [0]
        await confirmReload()
        assert.equal(await p.isDisabled('#save'), true)
        await p.getByLabel('选择已有记录').selectOption('0')
        assert.equal(await p.inputValue('#name'), '参考0')
        await p.fill('#note', '草稿')
        await p.getByLabel('连接设置').click()
        await p.fill('#key', 'another-key')
        await p.getByText('保存设置').click()
        await p.waitForSelector('#note')
        assert.equal(await p.inputValue('#note'), '草稿')
        await p.getByLabel('连接设置').click()
        await p.fill('#port','29123')
        await p.getByText('保存设置').click()
        await p.getByText(/收藏库暂不可用/).waitFor()
        assert.equal(await p.evaluate(async () => (await chrome.storage.local.get()).connection.port), 29120)
        await p.getByLabel('返回').click()
        assert.equal(await p.inputValue('#note'), '草稿')
        await p.getByLabel('连接设置').click()
        await p.fill('#port','29122')
        p.once('dialog', d => d.dismiss())
        await p.getByText('保存设置').click()
        await p.getByLabel('返回').click()
        assert.equal(await p.inputValue('#note'), '草稿')
        assert.equal(await p.evaluate(async () => (await chrome.storage.local.get()).connection.port), 29120)
        await p.getByLabel('连接设置').click()
        await p.fill('#port','29122')
        p.once('dialog', d => d.accept())
        await p.getByText('保存设置').click()
        await p.waitForSelector('#name')
        assert.equal(lookups.at(-1),'29122')
        assert.equal(await p.inputValue('#name'), '新库0')
        assert.equal(await p.inputValue('#note'), '内容0!!')
        await p.click('#save')
        ids = []
        await confirmReload()
        assert.equal(await p.isDisabled('#save'), true)
        await p.getByRole('button', { name:'重新收藏' }).click()
        assert.equal(await p.inputValue('#name'), '演示')
        await p.click('#save')
        await review.waitFor()
        assert.equal(await p.evaluate(() => window.lastSave.mode), 'create')
      }
      await ctx.close()
    }
    async function restrictedPopup(reachable) {
      const state = { reachable, status: 0, lookup: 0 }
      const ctx = await browser.newContext({ viewport: { width: 380, height: 590 }, colorScheme: 'light' })
      try {
        const p = await ctx.newPage()
        p.setDefaultTimeout(6000)
        await ctx.route('**/*', async (route) => {
          const u = new URL(route.request().url())
          if (u.hostname === '127.0.0.1') {
            if (route.request().method() === 'OPTIONS')
              return route.fulfill({
                status: 204,
                headers: {
                  'Access-Control-Allow-Origin': '*',
                  'Access-Control-Allow-Headers': 'authorization, content-type',
                  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
                },
              })
            if (u.pathname === '/v1/status') {
              state.status++
              if (state.reachable)
                return route.fulfill({
                  json: { service: 'guiji', version: 1 },
                  headers: { 'Access-Control-Allow-Origin': '*' },
                })
              return route.abort()
            }
            if (u.pathname === '/v1/lookup') state.lookup++
            return route.abort()
          }
          const name = u.pathname.slice(1)
          if (u.hostname !== 'test.invalid' || !/^([a-zA-Z0-9_-]+\/)?[a-zA-Z0-9_-]+\.(html|css|js)$/.test(name)) return route.abort()
          const type = name.endsWith('.css') ? 'text/css' : name.endsWith('.js') ? 'text/javascript' : 'text/html'
          await route.fulfill({ body: readFileSync('dist/' + name), contentType: type + '; charset=utf-8' })
        })
        await p.addInitScript(() => {
          Object.assign(window.chrome, {
            tabs: { query: async () => [{ title: '扩展管理', url: 'chrome://extensions/' }] },
            storage: { local: { get: async () => ({ connection: { port: 29120, key: 'fixture' } }) } },
            runtime: { sendMessage: async () => ({ error: 500 }) },
          })
        })
        await p.goto('https://test.invalid/index.html?window=preview')
        return { p, state, ctx }
      } catch (e) {
        await ctx.close()
        throw e
      }
    }
    async function expectStatus(p, text) {
      try {
        await p.waitForFunction((value) => document.querySelector('header .status')?.textContent?.trim() === value, text)
      } catch {
        assert.equal((await p.locator('header .status').textContent()).trim(), text)
      }
    }

    const online = await restrictedPopup(true)
    try {
      await expectStatus(online.p, '已连接')
      await online.p.getByText('此页面无法收藏，请在普通 HTTP 或 HTTPS 网页中使用。').waitFor()
      assert.equal(online.state.status, 1)
      assert.equal(online.state.lookup, 0)
    } finally {
      await online.ctx.close()
    }

    const offline = await restrictedPopup(false)
    try {
      await expectStatus(offline.p, '未连接')
      await offline.p.getByText('未连接到归集，请先启动客户端并开启浏览器集成。').waitFor()
      const retry = offline.p.getByText('重新连接', { exact: true })
      await retry.waitFor()
      offline.state.reachable = true
      await retry.click()
      await expectStatus(offline.p, '已连接')
      await offline.p.getByText('此页面无法收藏，请在普通 HTTP 或 HTTPS 网页中使用。').waitFor()
      assert.equal(offline.state.status, 2)
      assert.equal(offline.state.lookup, 0)
    } finally {
      await offline.ctx.close()
    }
    console.log(channel,browser.version(),'UI passed (mocked extension APIs)')
  } finally {await browser.close()}
}
