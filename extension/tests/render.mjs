// Actual Chrome/Edge engines with a stubbed extension API. Real MV3 + Rust is tested by smoke.mjs.
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

for (const channel of ['chrome','msedge']) {
  const browser=await chromium.launch({channel, headless:true})
  try {
    for (const [width,colorScheme,scale] of [[380,'light',1],[340,'dark',1.25],[310,'light',1.5]]) {
      const ctx=await browser.newContext({viewport:{width,height:590},colorScheme,deviceScaleFactor:scale})
      const p=await ctx.newPage()
      p.setDefaultTimeout(6000)
      await ctx.route('**/*', async route=>{
        const u=new URL(route.request().url())
        if(u.hostname==='127.0.0.1'){
          const payload=u.pathname==='/v1/status'?{service:'guiji',version:1}:{
            scope:'one',revision:'two',
            categories:[{id:'A',name:'课程资料',children:[{id:'B',name:'插图参考',children:[]}]}],
            tags:['设计','书单'],matches:[0,1].map(i=>({
              id:'site'+i,name:'参考'+i,categoryId:'B',note:'内容'+i,starred:false,tags:['非常长的标签'.repeat(10)]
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
        Object.assign(window.chrome,{
          tabs:{query:async()=>[{title:'演示',url:'https://example.org/'}]},
          storage:{local:{get:async()=>({connection:{port:29120,key:'fixture'}})}},
          runtime:{sendMessage:async()=>({error:500})}
        })
      })
      await p.goto('https://test.invalid/index.html?window=preview')
      await p.getByLabel('选择已有记录').selectOption('1')
      assert.equal(await p.inputValue('#name'),'参考1')
      assert.equal(await p.inputValue('#note'),'内容1')
      await p.click('#category')
      await p.getByLabel('展开或折叠').click()
      await p.getByText('插图参考',{exact:true}).click()
      await p.fill('#tag','新标签')
      await p.press('#tag','Enter')
      await p.locator('.tags .chip').last().waitFor()
      await p.fill('#note','回归测试')
      await p.click('#tag')
      await p.click('#save')
      await p.getByRole('alert').waitFor()
      assert.equal(await p.inputValue('#note'),'回归测试')
      assert.equal(await p.locator('#app').evaluate(el=>el.scrollWidth===el.clientWidth),true)
      assert.equal(await p.locator('main').evaluate(el=>el.scrollWidth===el.clientWidth),true)
      assert.equal(await p.locator('footer').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight+1),true)
      await ctx.close()
    }
    console.log(channel,browser.version(),'UI passed (mocked extension APIs)')
  } finally {await browser.close()}
}
