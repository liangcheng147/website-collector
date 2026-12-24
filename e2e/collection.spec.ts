import { test, expect } from '@playwright/test'

test.beforeEach(async ({page}) => {
  await page.addInitScript(() => {
    const sites = Array.from({length: 2000}, (_, i) => ({
      name: '收藏 ' + i, url:'https://example.org/'+i, id:String(i), tags:['标签'+(i%12)],
      status:'unknown', lastCheck:null, note:i === 32 ? '搜索验证' : '', categoryId:i%2?'dev':null,
    }))
    const data = { sites, categories:[{ id:'dev', name:'开发', children:[] }], version:1, recycleBin:[],
      tags:Array.from({length:12},(_,i)=>'标签'+i) }
    Object.assign(window, { __TAURI_INTERNALS__: { invoke: async (cmd: string, args: any) => {
      switch (cmd) {
        case 'read_snapshot': {
          const ipc = (window as unknown as { __TAURI_INTERNALS__: { invoke(cmd: string): Promise<unknown> } }).__TAURI_INTERNALS__
          return { data: await ipc.invoke('load_data'), stamp: { path: 'fixture/websites.json', mtimeMs: 1, size: 1 } }
        }
        case 'load_data': return JSON.parse(localStorage.library ?? JSON.stringify(data))
        case 'save_data': localStorage.library = JSON.stringify(args.data); return { ok: true, stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 2 } }
        case 'plugin:dialog|open': return 'demo.md'
        case 'preview_import': {
          const rows = [
            ...Array.from({ length: 1 }, (_, i) => ({ id: 'new' + i, source: 'demo.md', sourceLine: i + 1, name: '新站' + i, url: 'https://new.example/' + i, category: '', tags: [], note: '', starred: false, valid: true, duplicate: false, conflict: false, error: null })),
            ...Array.from({ length: 2 }, (_, i) => ({ id: 'conf' + i, source: 'demo.md', sourceLine: i + 2, name: '冲突' + i, url: 'https://conflict.example/' + i, category: '', tags: [], note: '', starred: false, valid: true, duplicate: false, conflict: true, error: null })),
            ...Array.from({ length: 3 }, (_, i) => ({ id: 'dup' + i, source: 'demo.md', sourceLine: i + 4, name: '重复' + i, url: 'https://dup.example/' + i, category: '', tags: [], note: '', starred: false, valid: true, duplicate: true, conflict: false, error: null })),
            ...Array.from({ length: 4 }, (_, i) => ({ id: 'bad' + i, source: 'demo.md', sourceLine: i + 7, name: '无效' + i, url: 'not-a-url-' + i, category: '', tags: [], note: '', starred: false, valid: false, duplicate: false, conflict: false, error: '无效网址' })),
          ]
          return {
            data: { ...data, sites: [...sites, { ...sites[0], id: 'new', url: 'https://new.example/' }] },
            added: 1, conflicts: 2, duplicates: 3, invalid: 4, source: 'demo.md', targetVersion: 1, rows,
          }
        }
        case 'get_data_stamp': return { path: 'fixture/websites.json', mtimeMs: 1, size: 1 }
        case 'save_data_checked': localStorage.library = JSON.stringify(args.data); return { ok: true, stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 2 } }
        case 'create_backup': return { path: 'fixture/backups/backup-1.json', fileName: 'backup-1.json', size: 1, createdAt: 1, kind: 'manual', locked: false, siteCount: 0, source: 'manual', note: '' }
        case 'list_backups': return []
        case 'get_settings': return { theme: 'system', palette: 'graphite', autoCheckUpdate:false, autoFetchFavicon:false }
        case 'get_data_location': return {dir:'fixture', isFallback:false}
        case 'is_maximized': return false
        case 'check_connectivity_cmd': return true
        case 'check_site_once_cmd': return {status:'ok', usedUrl:args.url}
        case 'set_settings': case 'plugin:opener|open_url': return
        default: if (!cmd.startsWith('plugin:')) throw Error('unhandled '+cmd)
      }
    } } })
  })
  await page.setViewportSize({width:900,height:600})
  await page.goto('/')
  await expect(page.locator('footer')).toContainText('共 2000 个')
})

test('compact window, folded tags and virtual scrolling',async ({page}) => {
  const side = page.locator('aside')
  const tagList = side.locator('[data-testid="tag-list"]')
  const main = page.locator('main.content')
  const mainWidth = (await main.boundingBox())!.width
  const beforeHeight = (await tagList.boundingBox())!.height
  await expect(side.locator('.tag-chip')).toHaveCount(6)
  await expect(side.locator('[data-testid="tag-panel"]')).toHaveCount(0)

  // 滚到展开按钮后再展开
  const scroll = side.locator('.sidebar-scroll')
  await scroll.evaluate(el => { el.scrollTop = el.scrollHeight })
  const more = side.locator('[data-testid="tag-more"]')
  await expect(more).toBeInViewport()
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  await expect(more).toContainText('展开全部 +6')

  await more.click()
  await expect(side.locator('[data-testid="tag-panel"]')).toHaveCount(0)
  await expect(more).toHaveText('收起')
  await expect(more).toHaveAttribute('aria-expanded', 'true')
  await expect(side.locator('.tag-chip')).toHaveCount(12)
  const afterHeight = (await tagList.boundingBox())!.height
  expect(afterHeight).toBeGreaterThan(beforeHeight)
  // 标题与第一个标签没有被覆盖，标签区仍在侧栏滚动区内
  const title = await side.locator('.sidebar-tags .group-label').boundingBox()
  const firstChip = await side.locator('.tag-chip').first().boundingBox()
  const scrollBox = await scroll.boundingBox()
  expect(firstChip!.y).toBeGreaterThanOrEqual(title!.y + title!.height - 1)
  expect(firstChip!.y + firstChip!.height).toBeLessThanOrEqual(scrollBox!.y + scrollBox!.height + 1)
  // 展开不推动右侧列表宽度，也不产生页面横向溢出
  expect(Math.abs((await main.boundingBox())!.width - mainWidth)).toBeLessThanOrEqual(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
  // 只有一个滚动区：标签列表自身不滚动
  expect(await tagList.evaluate(el => el.scrollHeight > el.clientHeight + 1)).toBe(false)
  await expect(side.getByText('回收站')).toBeInViewport()

  await more.click()
  await expect(side.locator('.tag-chip')).toHaveCount(6)
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  await expect(side.locator('[data-testid="tag-panel"]')).toHaveCount(0)

  await expect(side.locator('.sidebar-scroll')).toBeInViewport()
  await expect(side.getByText('回收站')).toBeInViewport()
  expect(await page.locator('tbody tr').count()).toBeLessThan(100)
  await page.locator('main').evaluate(el=>{el.scrollTop = el.scrollHeight})
  await expect(page.locator('tbody')).toContainText('收藏 1999')
  await page.keyboard.press('Control+f')
  await page.locator('[data-testid="search-input"] input').fill('搜索验证 标签8')
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await expect(page.locator('mark').first()).toBeVisible()
})

test('stars, opener and history survive reload',async ({page}) => {
  await page.locator('tbody [title="添加星标"]').first().click()
  await page.locator('aside').getByText('星标收藏').click()
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await page.locator('.link-text').click()
  await page.waitForFunction(()=>JSON.parse(localStorage.library).sites[0].visits===1)
  await page.reload()
  await page.locator('aside').getByText('访问与添加').click()
  await page.locator('.n-dropdown-option').getByText('最近访问').click()
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await expect(page.locator('[title="取消星标"]')).toHaveCount(1)
})

test('switching categories drops hidden selections and batch add skips duplicates',async ({page}) => {
  await page.locator('tbody .name-text').first().click()
  await page.locator('aside').getByText('开发').click()
  await expect(page.locator('.batchbar')).toBeHidden()
  await page.keyboard.press('Control+n')
  const modal = page.getByTestId('modal-add-edit')
  await modal.getByText('批量添加').click()
  await modal.locator('textarea').first().fill('https://a.dev\nhttps://a.dev\nhttps://b.dev\nbad')
  await expect(modal).toContainText('可添加 2 条')
  await page.getByTestId('btn-save').click()
  await expect(page.locator('footer')).toContainText('共 2002 个')
  await page.waitForFunction(()=>JSON.parse(localStorage.library).sites[2001].categoryId==='dev')
})

test('context check uses the selected IDs captured before the menu closes',async ({page}) => {
  await page.locator('tbody .n-checkbox').nth(0).click()
  await page.locator('tbody .n-checkbox').nth(1).click()
  await page.locator('tbody .name-text').first().click({button:'right'})
  await page.locator('.context-menu [role="menuitem"]').getByText('检测所选').click()
  await expect(page.locator('tbody .status.ok')).toHaveCount(2)
})

test('import preview stays read-only until explicitly confirmed', async ({ page }) => {
  await page.getByTestId('btn-more').click()
  await page.getByTestId('btn-import-export').click()
  const dialog = page.getByTestId('modal-import-export')
  await dialog.getByText('导入 MD').click()
  await expect(dialog).toContainText('共 10 条')
  await expect(dialog).toContainText('可导入 6')
  await expect(dialog).toContainText('文件内重复 3')
  await expect(dialog).toContainText('库内冲突 2')
  await expect(dialog).toContainText('无效 4')
  await dialog.getByText('返回').click()
  expect(await page.evaluate(() => localStorage.getItem('library'))).toBeNull()
  await dialog.getByText('导入 MD').click()
  await dialog.getByText('确认合并').click()
  await expect(page.locator('footer')).toContainText('共 2001 个')
  await page.reload()
  await expect(page.locator('footer')).toContainText('共 2001 个')
})
