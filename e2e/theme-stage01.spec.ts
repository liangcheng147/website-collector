/**
 * Stage 01 acceptance: eight themes × light/dark across main page, context menu,
 * settings/add modals and manage page, plus legacy palette mapping, system
 * theme switching, preview cancel, save failure/retry, restart and zoom.
 *
 * All IPC is mocked in-memory / localStorage. No user data or backend files.
 * Set STAGE01_SCREENSHOTS=1 to write evidence screenshots to
 * output/playwright/stage01/.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

const SHOTS = process.env.STAGE01_SCREENSHOTS === '1'
const SHOT_DIR = path.resolve('output/playwright/stage01')

type ThemeId = 'graphite' | 'harbor' | 'paper' | 'iris' | 'ink' | 'steel' | 'moss' | 'blueprint'
type Mode = 'light' | 'dark'
type TokenMap = Record<Mode, Record<string, string>>

const THEMES: Record<ThemeId, { radius: number; chip: number; tokens: TokenMap }> = {
  graphite: {
    radius: 6, chip: 4,
    tokens: {
      light: { bg: '#ffffff', side: '#f6f8f8', fg: '#20292b', mut: '#58696c', p: '#006f66', soft: '#dcf2ed', rail: '#f1f4f4', tag: '#eff3f3', tagInk: '#4f6161' },
      dark: { bg: '#1b2023', side: '#20272a', fg: '#e6edef', mut: '#a3b0b6', p: '#56d5c3', soft: '#193f3d', rail: '#151a1d', tag: '#273134', tagInk: '#b4c4c7' },
    },
  },
  harbor: {
    radius: 5, chip: 4,
    tokens: {
      light: { bg: '#ffffff', side: '#f2f5fa', fg: '#192941', mut: '#526580', p: '#2658bf', soft: '#e0ebff', rail: '#192e4a', tag: '#e8effb', tagInk: '#325693' },
      dark: { bg: '#151f30', side: '#19263a', fg: '#e4edff', mut: '#a4b8d4', p: '#91b9ff', soft: '#243d62', rail: '#0d1728', tag: '#243853', tagInk: '#b4d0ff' },
    },
  },
  paper: {
    radius: 4, chip: 3,
    tokens: {
      light: { bg: '#fffdf6', side: '#f8f4e9', fg: '#313729', mut: '#686756', p: '#365f46', soft: '#e2ecdc', rail: '#f2eddf', tag: '#f1ead8', tagInk: '#71532e' },
      dark: { bg: '#23241e', side: '#292a22', fg: '#f4efdf', mut: '#bfb9a3', p: '#a6d3a6', soft: '#344938', rail: '#1b1f18', tag: '#393327', tagInk: '#e6c695' },
    },
  },
  iris: {
    radius: 9, chip: 16,
    tokens: {
      light: { bg: '#ffffff', side: '#f8f7fc', fg: '#28263b', mut: '#68647c', p: '#6546b5', soft: '#eee7ff', rail: '#f1eefb', tag: '#f0eafa', tagInk: '#634b93' },
      dark: { bg: '#201e2b', side: '#272433', fg: '#f0ebfa', mut: '#b7adc9', p: '#c3aaff', soft: '#453663', rail: '#191625', tag: '#382e50', tagInk: '#d8c5ff' },
    },
  },
  ink: {
    radius: 2, chip: 2,
    tokens: {
      light: {
        bg: '#ffffff', side: '#f4f4f1', fg: '#141413', mut: '#5b5b57', line: '#d8d8d2',
        hover: '#efefea', p: '#141413', on: '#ffffff', soft: '#e7e7e1', rail: '#eeeee9',
        railText: '#1b1b19', railMuted: '#686862', railHover: '#e2e2dc', railActive: '#141413',
        railInk: '#ffffff', tag: '#eeeee8', tagInk: '#3b3b37', desk: '#dcdcd5',
      },
      dark: {
        bg: '#121211', side: '#191918', fg: '#f0f0e9', mut: '#a1a19a', line: '#33332f',
        hover: '#201f1d', p: '#f0f0e9', on: '#121211', soft: '#2c2c27', rail: '#0c0c0b',
        railText: '#e8e8e1', railMuted: '#989890', railHover: '#1c1b19', railActive: '#f0f0e9',
        railInk: '#121211', tag: '#24231f', tagInk: '#cfcfc5', desk: '#070706',
      },
    },
  },
  steel: {
    radius: 0, chip: 0,
    tokens: {
      light: {
        bg: '#f5f6f5', side: '#ebeceb', fg: '#182026', mut: '#56616a', line: '#c9ced1',
        hover: '#e8ebec', p: '#27363f', on: '#ffffff', soft: '#dde4e8', rail: '#e3e6e7',
        railText: '#1d272e', railMuted: '#59656d', railHover: '#d6dadd', railActive: '#27363f',
        railInk: '#ffffff', tag: '#e4e8ea', tagInk: '#3a4852', desk: '#d4d8da',
      },
      dark: {
        bg: '#14191c', side: '#1a2125', fg: '#e6ecef', mut: '#9fabb2', line: '#354148',
        hover: '#222b30', p: '#c2d3dc', on: '#10171b', soft: '#2b3a43', rail: '#0f1417',
        railText: '#dde5e9', railMuted: '#94a1a9', railHover: '#1d262b', railActive: '#c2d3dc',
        railInk: '#10171b', tag: '#243037', tagInk: '#bccbd4', desk: '#080c0e',
      },
    },
  },
  moss: {
    radius: 4, chip: 3,
    tokens: {
      light: {
        bg: '#fbfcf8', side: '#f1f4ec', fg: '#1e2a20', mut: '#5c6b5d', line: '#dde4d8',
        hover: '#eef3e8', p: '#4c6328', on: '#ffffff', soft: '#dde9c8', rail: '#eef2e6',
        railText: '#243322', railMuted: '#61705d', railHover: '#e3ead9', railActive: '#4c6328',
        railInk: '#ffffff', tag: '#e9efdd', tagInk: '#4f6027', desk: '#dfe4d7',
      },
      dark: {
        bg: '#181d16', side: '#1e241b', fg: '#eaf0e2', mut: '#a8b3a0', line: '#313a2d',
        hover: '#252d22', p: '#b9cf82', on: '#1c260c', soft: '#33421f', rail: '#121610',
        railText: '#e2ead8', railMuted: '#9aa792', railHover: '#20271c', railActive: '#4c6328',
        railInk: '#f3f9e8', tag: '#293124', tagInk: '#c4d49a', desk: '#0b0f09',
      },
    },
  },
  blueprint: {
    radius: 3, chip: 2,
    tokens: {
      light: {
        bg: '#fbfdff', side: '#eff5fa', fg: '#172736', mut: '#556b7e', line: '#d8e4ee',
        hover: '#e8f2f9', p: '#1b4f7a', on: '#ffffff', soft: '#d5e8f4', rail: '#edf4fa',
        railText: '#18344a', railMuted: '#546b7f', railHover: '#e0ecf5', railActive: '#1b4f7a',
        railInk: '#ffffff', tag: '#e2eef6', tagInk: '#235a7f', desk: '#dae4ec',
      },
      dark: {
        bg: '#0d151d', side: '#121d28', fg: '#e6eff6', mut: '#9db0c1', line: '#283948',
        hover: '#182733', p: '#8fd3f4', on: '#08212e', soft: '#1f3d50', rail: '#08111a',
        railText: '#dfeaf3', railMuted: '#8da2b5', railHover: '#152431', railActive: '#8fd3f4',
        railInk: '#08212e', tag: '#1b2f3d', tagInk: '#a8d8ef', desk: '#060b10',
      },
    },
  },
}

const MARK_RADIUS: Record<ThemeId, string> = {
  graphite: '7px', harbor: '6px', paper: '5px', iris: '8px',
  ink: '0px', steel: '0px', moss: '4px', blueprint: '2px',
}

const TITLEBAR_TOKEN: Record<ThemeId, 'side' | 'rail' | 'bg'> = {
  graphite: 'side', harbor: 'rail', paper: 'side', iris: 'side',
  ink: 'bg', steel: 'rail', moss: 'bg', blueprint: 'side',
}

const CHIP_RADIUS: Record<ThemeId, string> = {
  graphite: '4px', harbor: '4px', paper: '3px', iris: '16px',
  ink: '0px', steel: '0px', moss: '3px', blueprint: '2px',
}

const NEW_THEME_IDS: readonly ThemeId[] = ['ink', 'steel', 'moss', 'blueprint']

const STATUS = {
  light: { ok: '#18805c', restricted: '#45629e', error: '#935c06', dead: '#b8313b', star: '#da9417' },
  dark: { ok: '#60c599', restricted: '#97baf9', error: '#efb748', dead: '#ff8585', star: '#efb748' },
}

const LEGACY: Record<string, string> = {
  teal: 'graphite', slate: 'graphite',
  ocean: 'harbor', sky: 'harbor', indigo: 'harbor',
  amber: 'paper', stone: 'paper', emerald: 'paper',
  violet: 'iris', rose: 'iris', plum: 'iris',
}

const BASE_SETTINGS = {
  theme: 'system', palette: 'graphite', zoom: 100,
  sidebarCollapsed: [], collapsedCategories: [],
  autoCheckUpdate: false, autoFetchFavicon: false,
  autoCheck: false, checkInterval: 0, checkScope: 'all', retryCount: 1, concurrency: 3,
  backupLimit: 10, recordVisits: false, staleOnly: false,
}

function hexToRgb(hex: string): string {
  const value = parseInt(hex.slice(1), 16)
  return `rgb(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255})`
}

function insetCount(shadow: string): number {
  return (shadow.match(/\binset\b/g) ?? []).length
}

function expectTranslucentShadow(shadow: string, px?: string) {
  expect(shadow).not.toBe('none')
  if (px) expect(shadow).toContain(px)
  expect(shadow).toMatch(/(?:,|\/)\s*0?\.\d+\)/)
}

function expectVisibleBackground(value: string) {
  expect(value).not.toBe('transparent')
  expect(value).not.toBe('rgba(0, 0, 0, 0)')
  expect(value).not.toMatch(/(?:,|\/)\s*0(?:\.0+)?\)$/)
}

interface Seed {
  settings?: Record<string, unknown>
  paletteCache?: string
  themeCache?: string
  failSave?: boolean
  colorScheme?: 'light' | 'dark'
}

async function mockApp(page: Page, seed: Seed = {}) {
  if (seed.colorScheme) await page.emulateMedia({ colorScheme: seed.colorScheme })
  await page.addInitScript((initial) => {
    const defaults = {
      theme: 'system', palette: 'graphite', zoom: 100,
      sidebarCollapsed: [], collapsedCategories: [],
      autoCheckUpdate: false, autoFetchFavicon: false,
      autoCheck: false, checkInterval: 0, checkScope: 'all', retryCount: 1, concurrency: 3,
      backupLimit: 10, recordVisits: false, staleOnly: false,
    }
    if (!localStorage.getItem('mock-seeded')) {
      if (initial.settings) localStorage.setItem('mock-settings', JSON.stringify(initial.settings))
      if (initial.paletteCache) localStorage.setItem('site-collector-palette', initial.paletteCache)
      if (initial.themeCache) localStorage.setItem('site-collector-theme', initial.themeCache)
      if (initial.failSave) localStorage.setItem('mock-fail-save', '1')
      localStorage.setItem('mock-seeded', '1')
    }
    function loadSettings() {
      try {
        const raw = localStorage.getItem('mock-settings')
        return raw ? { ...defaults, ...JSON.parse(raw) } : { ...defaults }
      } catch {
        return { ...defaults }
      }
    }
    const sites = [
      { id: 's1', name: '归集文档', url: 'https://docs.example.org/guide', categoryId: 'cat-fe', tags: ['前端', '文档'], status: 'ok', lastCheck: '2026-12-20T08:00:00Z', note: '主站' },
      { id: 's2', name: '港湾工具', url: 'https://harbor.example.org/tools', categoryId: 'cat-tools', tags: ['工具'], status: 'restricted', lastCheck: '2026-12-19T08:00:00Z', note: '需登录' },
      { id: 's3', name: '纸墨笔记', url: 'https://paper.example.org/notes', categoryId: 'cat-be', tags: ['文档'], status: 'error', lastCheck: '2026-12-18T08:00:00Z', note: '' },
      { id: 's4', name: '暮紫归档', url: 'https://iris.example.org/archive', categoryId: 'cat-dev', tags: ['前端'], status: 'dead', lastCheck: '2026-12-17T08:00:00Z', note: '' },
    ]
    const categories = [
      { id: 'cat-dev', name: '开发', children: [
        { id: 'cat-fe', name: '前端', children: [] },
        { id: 'cat-be', name: '后端', children: [] },
      ] },
      { id: 'cat-tools', name: '工具', children: [] },
    ]
    let nextId = 10
    ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args: Record<string, unknown>) => {
        switch (cmd) {
          case 'read_snapshot': {
            const ipc = (window as unknown as { __TAURI_INTERNALS__: { invoke(cmd: string): Promise<unknown> } }).__TAURI_INTERNALS__
            return { data: await ipc.invoke('load_data'), stamp: { path: 'fixture/websites.json', mtimeMs: 1, size: 1 } }
          }
          case 'load_data':
            return { version: 1, categories, sites, recycleBin: [], tags: ['前端', '后端', '工具', '文档'] }
          case 'get_data_stamp': return { path: 'fixture/websites.json', mtimeMs: 1, size: 1 }
          case 'save_data_checked': return { ok: true, stamp: { path: 'fixture/websites.json', mtimeMs: 2, size: 2 } }
          case 'save_data':
            return { ok: true }
          case 'get_settings':
            return loadSettings()
          case 'set_settings':
            if (localStorage.getItem('mock-fail-save') === '1') throw new Error('disk full')
            localStorage.setItem('mock-settings', JSON.stringify(args.settings))
            return undefined
          case 'get_data_location':
            return { dir: '/tmp/stage01-data', isFallback: false }
          case 'get_data_file_path':
            return '/tmp/stage01-data/data.json'
          case 'list_backups':
            return []
          case 'plugin:app|version':
            return '0.5.0-test'
          case 'is_maximized':
            return false
          case 'check_connectivity_cmd':
            return true
          case 'check_site_once_cmd':
            return { status: 'ok', usedUrl: args.url }
          case 'verify_site_webview_cmd':
            return { status: 'ok', usedUrl: args.url }
          case 'fetch_site_title':
            try { return new URL(String(args.url)).hostname } catch { return args.url }
          case 'plugin:event|listen':
            return 1
          case 'plugin:window|is_maximized':
            return false
          default:
            return undefined
        }
      },
    }
    void nextId
  }, seed)
}

async function boot(page: Page, seed: Seed = {}) {
  await mockApp(page, seed)
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  await expect(page.locator('[data-testid="btn-settings"]')).toBeVisible()
}

async function readSettings(page: Page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('mock-settings') || 'null'))
}

async function cache(page: Page) {
  return page.evaluate(() => ({
    theme: localStorage.getItem('site-collector-theme'),
    palette: localStorage.getItem('site-collector-palette'),
  }))
}

async function openSettings(page: Page) {
  await page.click('[data-testid="btn-settings"]')
  await expect(page.locator('[data-testid="modal-settings"]')).toBeVisible()
}

async function closeSettingsWithEsc(page: Page) {
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="modal-settings"]')).toBeHidden()
}

async function applyAppearance(page: Page, palette: ThemeId, mode: Mode) {
  await openSettings(page)
  await page.click(`[data-testid="theme-card-${palette}"]`)
  await page.click(`[data-testid="appearance-mode-${mode}"]`)
  await page.click('[data-testid="btn-apply-appearance"]')
  await expect(page.locator('[data-testid="appearance-msg"]')).toContainText('外观已应用')
  await closeSettingsWithEsc(page)
}

async function screenshot(page: Page, name: string) {
  if (!SHOTS) return
  fs.mkdirSync(SHOT_DIR, { recursive: true })
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`), animations: 'disabled' })
}

async function openRowMenu(page: Page) {
  const row = page.locator('.site-table tbody tr:not([aria-hidden="true"])').first()
  await row.click({ button: 'right' })
  const menu = page.locator('.context-menu').first()
  await expect(menu).toBeVisible()
  return menu
}

async function closeRowMenu(page: Page) {
  await page.keyboard.press('Escape')
  if (await page.locator('.context-menu').first().isVisible().catch(() => false)) {
    await page.mouse.click(500, 10)
  }
  await expect(page.locator('.context-menu').first()).toBeHidden()
}

test.describe('Stage 01 themes', () => {
  test('defaults are graphite + system + 100%, with 8 theme cards in 2 columns and mode controls', async ({ page }) => {
    await boot(page)
    await expect(page.locator('html')).toHaveAttribute('data-palette', 'graphite')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    expect(await cache(page)).toEqual({ theme: 'system', palette: 'graphite' })
    await expect(page.locator('.app')).toHaveCSS('transform', 'none')

    await openSettings(page)
    const pane = page.locator('[data-testid="appearance-pane"]')
    await expect(pane).toBeVisible()
    // 旧控件/独立色点/自定义强调色不再出现
    await expect(page.locator('.n-radio-group')).toHaveCount(0)
    await expect(page.locator('.palette-swatch, .palette-dot, .palette-grid, input[type="color"]')).toHaveCount(0)

    const grid = pane.locator('.theme-grid')
    await expect(grid).toHaveCSS('grid-template-columns', /^\d+(\.\d+)?px \d+(\.\d+)?px$/)
    const cards = pane.locator('.theme-card')
    await expect(cards).toHaveCount(8)
    const names: Record<ThemeId, string> = {
      graphite: '石墨青', harbor: '深港蓝', paper: '松墨纸', iris: '暮紫',
      ink: '铅印', steel: '钢构', moss: '苔墨', blueprint: '蓝晒',
    }
    for (const id of ['graphite', 'harbor', 'paper', 'iris', 'ink', 'steel', 'moss', 'blueprint'] as ThemeId[]) {
      const card = page.locator(`[data-testid="theme-card-${id}"]`)
      await expect(card).toHaveAttribute('role', 'radio')
      await expect(card.locator('.theme-sketch.sketch i')).toHaveCount(4)
      await expect(card.locator('.theme-swatches i')).toHaveCount(5)
      await expect(card).toContainText(names[id])
      const box = await card.boundingBox()
      expect(box?.height).toBeGreaterThanOrEqual(76)
      expect(box?.height).toBeLessThanOrEqual(80)
    }
    await expect(page.locator('[data-testid="theme-card-graphite"]')).toHaveAttribute('aria-checked', 'true')
    await expect(page.locator('[data-testid="theme-card-graphite"] .theme-check')).toHaveCount(1)
    await expect(page.locator('[data-testid="theme-card-harbor"]')).toHaveAttribute('aria-checked', 'false')
    await expect(page.locator('[data-testid="appearance-mode-system"]')).toHaveAttribute('aria-checked', 'true')
    await expect(page.locator('[data-testid="appearance-mode-light"]')).toHaveAttribute('role', 'radio')
    await expect(page.locator('[data-testid="appearance-mode-dark"]')).toHaveAttribute('role', 'radio')
  })

  test('8 themes × light/dark render home, context menu, modals and manage page', async ({ page }) => {
    test.setTimeout(360_000)
    await boot(page)

    for (const palette of ['graphite', 'harbor', 'paper', 'iris', 'ink', 'steel', 'moss', 'blueprint'] as ThemeId[]) {
      for (const mode of ['light', 'dark'] as Mode[]) {
        const spec = THEMES[palette]
        const t = spec.tokens[mode]
        const label = `${palette}-${mode}`
        await applyAppearance(page, palette, mode)

        const root = await page.evaluate((paletteId) => {
          const html = document.documentElement
          const rs = getComputedStyle(html)
          const cssVar = (name: string) => rs.getPropertyValue(name).trim()
          const bg = (sel: string) => {
            const el = document.querySelector(sel)
            return el ? getComputedStyle(el).backgroundColor : null
          }
          const sideRow = document.querySelector('.sidebar .side-row.active')
          const before = sideRow ? getComputedStyle(sideRow, '::before') : null
          return {
            palette: html.dataset.palette,
            theme: html.dataset.theme,
            vars: {
              bg: cssVar('--bg'), side: cssVar('--side'), fg: cssVar('--fg'), p: cssVar('--p'),
              soft: cssVar('--soft'), rail: cssVar('--rail'), tag: cssVar('--tag'), tagInk: cssVar('--tag-ink'),
              line: cssVar('--line'), railText: cssVar('--rail-text'), railMuted: cssVar('--rail-muted'),
              railActive: cssVar('--rail-active'), railInk: cssVar('--rail-ink'), on: cssVar('--on'),
              statusOk: cssVar('--status-ok'),
              radiusControl: cssVar('--radius-control'), radiusOverlay: cssVar('--radius-overlay'), radiusChip: cssVar('--radius-chip'),
            },
            sidebarBg: bg('.sidebar'),
            titlebarBg: bg('.titlebar'),
            contentBg: bg('.content'),
            titlebarBrandFont: getComputedStyle(document.querySelector('.titlebar .brand')!).fontFamily,
            markRadius: getComputedStyle(document.querySelector('.titlebar .mark')!).borderRadius,
            sidebarActive: sideRow ? {
              clipPath: getComputedStyle(sideRow).clipPath,
              boxShadow: getComputedStyle(sideRow).boxShadow,
              beforeWidth: before?.width,
              beforeHeight: before?.height,
              beforeBg: before?.backgroundColor,
            } : null,
            chipRadius: getComputedStyle(document.querySelector('.site-table .chip')!).borderRadius,
            chipShadow: getComputedStyle(document.querySelector('.site-table .chip')!).boxShadow,
            addRadius: getComputedStyle(document.querySelector('[data-testid="btn-add"]')!).borderRadius,
            addPadding: getComputedStyle(document.querySelector('[data-testid="btn-add"]')!).paddingInlineStart,
            searchRadius: getComputedStyle(document.querySelector('.topbar-search .n-input-wrapper')!).borderRadius,
            firstOddBg: bg('.site-table tbody tr:not([aria-hidden="true"])'),
            firstOddTdBorder: getComputedStyle(document.querySelector('.site-table tbody td')!).borderBottomColor,
            nameWeight: getComputedStyle(document.querySelector('.site-table .name-text')!).fontWeight,
            nameSize: getComputedStyle(document.querySelector('.site-table .name-text')!).fontSize,
            bodySize: getComputedStyle(document.body).fontSize,
            bodyFont: getComputedStyle(document.body).fontFamily,
          }
        }, palette)

        expect(root.palette, label).toBe(palette)
        expect(root.theme, label).toBe(mode)
        expect(root.vars.bg, label).toBe(t.bg)
        expect(root.vars.side, label).toBe(t.side)
        expect(root.vars.fg, label).toBe(t.fg)
        expect(root.vars.p, label).toBe(t.p)
        expect(root.vars.soft, label).toBe(t.soft)
        expect(root.vars.rail, label).toBe(t.rail)
        expect(root.vars.tag, label).toBe(t.tag)
        expect(root.vars.tagInk, label).toBe(t.tagInk)
        if (NEW_THEME_IDS.includes(palette)) {
          expect(root.vars.line, label).toBe(t.line)
          expect(root.vars.railText, label).toBe(t.railText)
          expect(root.vars.railMuted, label).toBe(t.railMuted)
          expect(root.vars.railActive, label).toBe(t.railActive)
          expect(root.vars.railInk, label).toBe(t.railInk)
          expect(root.vars.on, label).toBe(t.on)
        }
        expect(root.vars.statusOk, label).toBe(STATUS[mode].ok)
        expect(root.vars.radiusControl, label).toBe(`${spec.radius}px`)
        expect(root.vars.radiusOverlay, label).toBe(`${spec.radius + 4}px`)
        expect(root.vars.radiusChip, label).toBe(`${spec.chip}px`)
        expect(root.sidebarBg, label).toBe(hexToRgb(t.rail))
        expect(root.titlebarBg, label).toBe(hexToRgb(t[TITLEBAR_TOKEN[palette]]))
        expect(root.contentBg, label).toBe(hexToRgb(t.bg))
        expect(root.bodySize, label).toBe('13px')
        expect(root.bodyFont, label).toContain('Microsoft YaHei UI')
        expect(root.nameSize, label).toBe('14px')
        expect(root.nameWeight, label).toBe(palette === 'ink' ? '700' : '500')
        expect(root.markRadius, label).toBe(MARK_RADIUS[palette])

        // 主题特有视觉
        if (palette === 'graphite') {
          expect(root.sidebarActive?.beforeWidth, label).toBe('3px')
          expect(root.sidebarActive?.beforeHeight, label).toBe('17px')
          expect(root.sidebarActive?.beforeBg, label).toBe(hexToRgb(t.p))
          expect(root.firstOddTdBorder, label).not.toBe('rgba(0, 0, 0, 0)')
        }
        if (palette === 'harbor') {
          expect(root.firstOddBg, label).not.toBe('rgba(0, 0, 0, 0)')
          expect(root.firstOddBg, label).not.toBe(hexToRgb(t.bg))
          expect(root.firstOddTdBorder, label).toBe('rgba(0, 0, 0, 0)')
        }
        if (palette === 'paper') {
          expect(root.titlebarBrandFont, label).toContain('Georgia')
          expect(root.sidebarActive?.clipPath, label).toContain('polygon')
          expect(root.chipShadow, label).toContain('inset')
        }
        if (palette === 'iris') {
          expect(root.addRadius, label).toBe('20px')
          expect(root.addPadding, label).toBe('15px')
          expect(root.searchRadius, label).toBe('20px')
          expect(root.firstOddTdBorder, label).toBe('rgba(0, 0, 0, 0)')
          expect(root.sidebarActive?.boxShadow, label).not.toBe('none')
        }
        expect(root.chipRadius, label).toBe(CHIP_RADIUS[palette])

        // 选中行：soft 底 + fg 字 + 3px p 左沿
        const row = page.locator('.site-table tbody tr:not([aria-hidden="true"])').first()
        await row.click()
        await expect(row).toHaveClass(/row-selected/)
        const selected = await row.evaluate((el, paletteId) => {
          const tr = el as HTMLElement
          const tds = Array.from(tr.querySelectorAll('td'))
          const first = tds.find(td => !td.classList.contains('spacer'))!
          const cs = getComputedStyle(tr)
          const firstCs = getComputedStyle(first)
          return {
            color: cs.color,
            boxShadow: cs.boxShadow,
            clipPath: cs.clipPath,
            firstBoxShadow: firstCs.boxShadow,
            firstBackground: firstCs.backgroundImage,
            selectedBg: paletteId === 'iris' ? firstCs.backgroundColor : cs.backgroundColor,
          }
        }, palette)
        expect(selected.color, label).toBe(hexToRgb(t.fg))
        if (palette === 'paper') {
          expect(selected.clipPath, label).toContain('polygon')
          expect(selected.boxShadow, label).toContain(hexToRgb(t.p))
        } else if (palette === 'iris') {
          expect(selected.firstBoxShadow, label).toContain(hexToRgb(t.p))
          expect(selected.firstBackground, label).toContain('linear-gradient')
        } else {
          expect(selected.boxShadow, label).toContain(hexToRgb(t.p))
        }
        await screenshot(page, `${label}-main`)

        // 右键菜单
        const menu = await openRowMenu(page)
        const menuStyle = await menu.evaluate((el) => {
          const cs = getComputedStyle(el)
          return { background: cs.backgroundColor, radius: cs.borderRadius, shadow: cs.boxShadow }
        })
        expect(menuStyle.background, label).toBe(hexToRgb(t.bg))
        expect(menuStyle.radius, label).toBe(`${spec.radius + 4}px`)
        await screenshot(page, `${label}-menu`)
        await closeRowMenu(page)

        // 设置弹窗（外观页）
        await openSettings(page)
        const modal = page.locator('[data-testid="modal-settings"]')
        const modalStyle = await modal.evaluate((el) => {
          const cs = getComputedStyle(el)
          const title = el.querySelector('.n-card-header__main') as HTMLElement | null
          const titleCs = title ? getComputedStyle(title) : null
          return {
            background: cs.backgroundColor,
            radius: cs.borderRadius,
            titleSize: titleCs?.fontSize,
            titleWeight: titleCs?.fontWeight,
          }
        })
        expect(modalStyle.background, label).toBe(hexToRgb(t.bg))
        expect(modalStyle.radius, label).toBe(`${spec.radius + 4}px`)
        expect(modalStyle.titleSize, label).toBe('17px')
        expect(modalStyle.titleWeight, label).toBe('700')
        await expect(page.locator(`[data-testid="theme-card-${palette}"]`)).toHaveAttribute('aria-checked', 'true')
        await expect(page.locator(`[data-testid="appearance-mode-${mode}"]`)).toHaveAttribute('aria-checked', 'true')
        await screenshot(page, `${label}-settings`)
        await closeSettingsWithEsc(page)
        await page.locator('.batch-cancel, [data-testid="modal-settings"]').first().waitFor({ state: 'hidden' }).catch(() => {})

        // 添加弹窗：主题色、圆角、按钮 32 / 输入 34
        if (await page.locator('.row-selected').count()) {
          await page.locator('.site-table tbody tr:not([aria-hidden="true"])').first().click()
        }
        await page.click('[data-testid="btn-add"]')
        const addModal = page.locator('[data-testid="modal-add-edit"]')
        await expect(addModal).toBeVisible()
        const addStyle = await addModal.evaluate((el) => {
          const cs = getComputedStyle(el)
          return { background: cs.backgroundColor, radius: cs.borderRadius }
        })
        expect(addStyle.background, label).toBe(hexToRgb(t.bg))
        expect(addStyle.radius, label).toBe(`${spec.radius + 4}px`)
        const inputBox = await page.locator('[data-testid="input-url"]').boundingBox()
        const saveBox = await page.locator('[data-testid="btn-save"]').boundingBox()
        expect(Math.round(inputBox?.height ?? 0), label).toBe(34)
        expect(Math.round(saveBox?.height ?? 0), label).toBe(32)
        await screenshot(page, `${label}-add-modal`)
        await page.keyboard.press('Escape')
        await expect(addModal).toBeHidden()

        // 管理页：无残留旧样式，八主题颜色一致
        await page.click('[data-testid="side-manage"]')
        const manage = page.locator('.manage')
        await expect(manage).toBeVisible()
        const manageStyle = await page.evaluate(() => {
          const title = document.querySelector('.manage-title') as HTMLElement
          const toolbar = document.querySelector('.manage-toolbar') as HTMLElement
          const bar = document.querySelector('.manage-bar') as HTMLElement
          return {
            titleFont: getComputedStyle(title).fontFamily,
            cardBg: getComputedStyle(toolbar).backgroundColor,
            barBg: getComputedStyle(bar).backgroundColor,
          }
        })
        expect(manageStyle.cardBg, label).toBe(hexToRgb(t.bg))
        expect(manageStyle.barBg, label).toBe(hexToRgb(t.side))
        if (palette === 'paper') expect(manageStyle.titleFont, label).toContain('Georgia')
        await screenshot(page, `${label}-manage`)
        await page.locator('.manage-bar .n-button').first().click()
        await expect(manage).toBeHidden()
        // 清除选择，避免下一步受批量条影响
        await page.keyboard.press('Escape')
        await expect(page.locator('.batchbar')).toHaveCount(0)
      }
    }
  })

  test('all 11 legacy palette ids and unknown values normalize to the new themes', async ({ page }) => {
    test.setTimeout(120_000)
    await boot(page)
    for (const [legacy, target] of Object.entries(LEGACY)) {
      await page.evaluate((legacyId) => {
        const settings = JSON.parse(localStorage.getItem('mock-settings') || '{}')
        localStorage.setItem('mock-settings', JSON.stringify({ ...settings, palette: legacyId }))
        localStorage.setItem('site-collector-palette', legacyId)
      }, legacy)
      await page.reload()
      await page.waitForLoadState('networkidle')
      await expect(page.locator('html')).toHaveAttribute('data-palette', target)
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
      const c = await cache(page)
      expect(c.palette, legacy).toBe(target)
      await openSettings(page)
      await expect(page.locator(`[data-testid="theme-card-${target}"]`)).toHaveAttribute('aria-checked', 'true')
      await closeSettingsWithEsc(page)
    }
    // 未知值回退 graphite
    await page.evaluate(() => {
      const settings = JSON.parse(localStorage.getItem('mock-settings') || '{}')
      localStorage.setItem('mock-settings', JSON.stringify({ ...settings, palette: 'not-a-theme' }))
      localStorage.setItem('site-collector-palette', 'not-a-theme')
    })
    await page.reload()
    await page.waitForLoadState('networkidle')
    await expect(page.locator('html')).toHaveAttribute('data-palette', 'graphite')
    expect((await cache(page)).palette).toBe('graphite')
    // 保存时也会规范化旧 ID
    await openSettings(page)
    await page.click('[data-testid="theme-card-paper"]')
    await page.click('[data-testid="btn-apply-appearance"]')
    await expect(page.locator('[data-testid="appearance-msg"]')).toContainText('外观已应用')
    expect((await readSettings(page)).palette).toBe('paper')
    expect((await cache(page)).palette).toBe('paper')
  })

  test('system mode follows live system changes; explicit modes stay fixed', async ({ page }) => {
    await boot(page, { colorScheme: 'light' })
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()))
      .toBe(THEMES.graphite.tokens.light.bg)

    await page.emulateMedia({ colorScheme: 'dark' })
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()))
      .toBe(THEMES.graphite.tokens.dark.bg)
    expect(await page.locator('.content').evaluate(el => getComputedStyle(el).backgroundColor))
      .toBe(hexToRgb(THEMES.graphite.tokens.dark.bg))

    await page.emulateMedia({ colorScheme: 'light' })
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')

    // 固定浅色时系统变深色不跟随
    await applyAppearance(page, 'paper', 'light')
    await page.emulateMedia({ colorScheme: 'dark' })
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await expect(page.locator('html')).toHaveAttribute('data-palette', 'paper')

    // 切回跟随系统会立即采用当前系统深色
    await openSettings(page)
    await page.click('[data-testid="appearance-mode-system"]')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await screenshot(page, 'system-dark-preview-settings')
    await closeSettingsWithEsc(page)
    expect((await readSettings(page)).theme).toBe('light')
    expect((await cache(page)).theme).toBe('light')
  })

  test('preview only changes the UI; cancel, close and Esc restore previous appearance and cache', async ({ page }) => {
    await boot(page, { colorScheme: 'light' })
    await applyAppearance(page, 'graphite', 'light')
    expect(await cache(page)).toEqual({ theme: 'light', palette: 'graphite' })
    const savedBefore = await readSettings(page)

    await openSettings(page)
    await page.click('[data-testid="theme-card-harbor"]')
    await page.click('[data-testid="appearance-mode-dark"]')
    await expect(page.locator('html')).toHaveAttribute('data-palette', 'harbor')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    expect(await readSettings(page)).toEqual(savedBefore)
    expect(await cache(page)).toEqual({ theme: 'light', palette: 'graphite' })
    await screenshot(page, 'preview-harbor-dark-before-cancel')

    // 取消按钮恢复
    await page.click('[data-testid="btn-cancel-appearance"]')
    await expect(page.locator('[data-testid="modal-settings"]')).toBeHidden()
    await expect(page.locator('html')).toHaveAttribute('data-palette', 'graphite')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    expect(await readSettings(page)).toEqual(savedBefore)
    expect(await cache(page)).toEqual({ theme: 'light', palette: 'graphite' })

    // Esc 恢复
    await openSettings(page)
    await page.click('[data-testid="theme-card-iris"]')
    await expect(page.locator('html')).toHaveAttribute('data-palette', 'iris')
    await closeSettingsWithEsc(page)
    await expect(page.locator('html')).toHaveAttribute('data-palette', 'graphite')
    expect(await readSettings(page)).toEqual(savedBefore)

    // 右上关闭（外观页已无重复的底部关闭）也走取消预览并恢复原外观
    await openSettings(page)
    await page.click('[data-testid="theme-card-paper"]')
    await expect(page.locator('html')).toHaveAttribute('data-palette', 'paper')
    await page.locator('[data-testid="modal-settings"] .n-card-header__close').click()
    await expect(page.locator('[data-testid="modal-settings"]')).toBeHidden()
    await expect(page.locator('html')).toHaveAttribute('data-palette', 'graphite')
    expect(await readSettings(page)).toEqual(savedBefore)
    expect(await cache(page)).toEqual({ theme: 'light', palette: 'graphite' })
  })

  test('save failure shows retry message, keeps preview, then retry persists and survives restart; zoom and default reset', async ({ page }) => {
    await boot(page, { colorScheme: 'light' })
    await page.evaluate(() => localStorage.setItem('mock-fail-save', '1'))

    await openSettings(page)
    await page.click('[data-testid="theme-card-harbor"]')
    await page.click('[data-testid="appearance-mode-dark"]')
    await page.click('[data-testid="btn-apply-appearance"]')
    const msg = page.locator('[data-testid="appearance-msg"]')
    await expect(msg).toContainText('保存失败')
    await expect(msg).toContainText('disk full')
    await expect(msg).toContainText('重试')
    await expect(page.locator('html')).toHaveAttribute('data-palette', 'harbor')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    expect(await readSettings(page)).toBeNull()
    expect(await cache(page)).toEqual({ theme: 'system', palette: 'graphite' })
    await expect(page.locator('[data-testid="theme-card-harbor"]')).toHaveAttribute('aria-checked', 'true')
    await expect(page.locator('[data-testid="btn-apply-appearance"]')).toBeEnabled()
    await screenshot(page, 'save-failure-retry')

    // 清除失败标记后直接重试
    await page.evaluate(() => localStorage.removeItem('mock-fail-save'))
    await page.click('[data-testid="btn-apply-appearance"]')
    await expect(msg).toContainText('外观已应用')
    const persisted = await readSettings(page)
    expect(persisted).toMatchObject({ palette: 'harbor', theme: 'dark' })
    expect(await cache(page)).toEqual({ theme: 'dark', palette: 'harbor' })
    await expect(page.locator('[data-testid="btn-apply-appearance"]')).toBeDisabled()

    // 缩放：显示页滑条 80–200，应用缩放 transform
    await page.locator('[data-testid="settings-tab-display"]').click()
    const slider = page.locator('.slider-row [role="slider"]').first()
    await expect(slider).toHaveAttribute('aria-valuemin', '80')
    await expect(slider).toHaveAttribute('aria-valuemax', '200')
    await slider.focus()
    for (let i = 0; i < 10; i++) await slider.press('ArrowRight')
    await expect.poll(async () => (await readSettings(page)).zoom).toBe(200)
    expect((await readSettings(page)).zoom).toBe(200)
    await expect(page.locator('.app')).toHaveCSS('transform', 'matrix(2, 0, 0, 2, 0, 0)')
    for (let i = 0; i < 12; i++) await slider.press('ArrowLeft')
    await expect.poll(async () => (await readSettings(page)).zoom).toBe(80)
    await expect(page.locator('.app')).toHaveCSS('transform', 'matrix(0.8, 0, 0, 0.8, 0, 0)')

    // 恢复默认外观只改主题/明暗，不清收藏也不改缩放
    await page.locator('[data-testid="settings-tab-theme"]').click()
    await page.click('[data-testid="theme-card-iris"]')
    await page.click('[data-testid="btn-reset-appearance"]')
    await page.locator('.n-dialog button', { hasText: '恢复默认' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-palette', 'graphite')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await page.click('[data-testid="btn-apply-appearance"]')
    await expect(msg).toContainText('外观已应用')
    const reset = await readSettings(page)
    expect(reset).toMatchObject({ theme: 'system', palette: 'graphite', zoom: 80 })
    expect(await cache(page)).toEqual({ theme: 'system', palette: 'graphite' })
    await expect(page.locator('.site-table tbody tr:not([aria-hidden="true"])')).toHaveCount(4)
    await closeSettingsWithEsc(page)

    // 重启后保留已保存的外观与缩放
    await applyAppearance(page, 'paper', 'dark')
    await openSettings(page)
    await page.locator('[data-testid="settings-tab-display"]').click()
    const slider2 = page.locator('.slider-row [role="slider"]').first()
    await slider2.focus()
    for (let i = 0; i < 2; i++) await slider2.press('ArrowRight')
    await expect.poll(async () => (await readSettings(page)).zoom).toBe(100)
    await closeSettingsWithEsc(page)

    await page.reload()
    await page.waitForLoadState('networkidle')
    await expect(page.locator('html')).toHaveAttribute('data-palette', 'paper')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    expect(await cache(page)).toEqual({ theme: 'dark', palette: 'paper' })
    expect((await readSettings(page)).zoom).toBe(100)
    await expect(page.locator('.site-table tbody tr:not([aria-hidden="true"])')).toHaveCount(4)
    await screenshot(page, 'restart-paper-dark')
  })

  for (const [palette, label] of [
    ['ink', '铅印'],
    ['steel', '钢构'],
    ['moss', '苔墨'],
    ['blueprint', '蓝晒'],
  ] as const) {
    test(`新主题视觉：${label}`, async ({ page }) => {
      test.setTimeout(60_000)
      // 关闭过渡动画，避免读取到搜索框/按钮背景色的过渡中间值
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await boot(page)
      for (const mode of ['light', 'dark'] as Mode[]) {
        await applyAppearance(page, palette, mode)
        const t = THEMES[palette].tokens[mode]
        const c = (key: string) => hexToRgb(t[key])
        const tag = `${palette}-${mode}`
        const mono = (font: string) => expect(font, `${tag} mono font`).toContain('Geist Variable Mono')
        const notMono = (font: string) => expect(font, `${tag} UI font`).not.toContain('Geist Variable Mono')

        const base = await page.evaluate(() => {
          const read = (selector: string, props: string[], pseudo?: string) => {
            const el = document.querySelector(selector)
            if (!el) throw new Error(`missing selector: ${selector}`)
            const cs = getComputedStyle(el, pseudo ?? null)
            return Object.fromEntries(props.map(prop => [prop, cs.getPropertyValue(prop)]))
          }
          const spacer = document.querySelector('.site-table tbody td.spacer')
          return {
            titlebar: read('.titlebar', ['background-color', 'border-bottom-width', 'border-bottom-style', 'border-bottom-color']),
            mark: read('.titlebar .mark', ['border-radius']),
            brand: read('.titlebar .brand', ['letter-spacing', 'font-weight']),
            btns: read('.titlebar .btns span', ['border-left-width', 'border-left-style', 'border-left-color', 'color']),
            topbar: read('.topbar', ['background-color', 'border-bottom-width', 'border-bottom-style', 'border-bottom-color']),
            sidebar: read('.sidebar', ['background-color', 'background-image', 'background-size']),
            sideRow: read('.sidebar .side-row', ['border-radius']),
            cnt: read('.sidebar .cnt', ['font-family']),
            groupLabel: read('.sidebar .group-label', ['color', 'font-family', 'font-weight', 'letter-spacing']),
            groupBefore: read('.sidebar .group-label', ['content'], '::before'),
            tagChip: read('.sidebar .tag-chip', [
              'background-color', 'color', 'border-top-width', 'border-top-style', 'border-top-color',
              'border-radius', 'box-shadow', 'font-family',
            ]),
            search: read('.topbar .topbar-search', ['background-color', 'font-family', 'border-radius']),
            searchWrapper: read('.topbar .topbar-search .n-input-wrapper', ['border-radius']),
            searchBorder: read('.topbar .topbar-search .n-input__border', [
              'border-top-width', 'border-top-style', 'border-top-color', 'border-radius',
            ]),
            topbarBtn: read('.topbar .n-button.topbar-btn', [
              'border-top-width', 'border-top-style', 'border-top-color', 'border-radius', 'background-color',
            ]),
            addBtn: read('.add-segmented .n-button', [
              'border-top-width', 'border-top-style', 'border-top-color', 'border-radius',
              'box-shadow', 'font-family', 'font-weight',
            ]),
            addMain: read('.add-segmented [data-testid="btn-add"]', ['font-weight']),
            th: read('.site-table thead th', [
              'background-color', 'color', 'border-bottom-width', 'border-bottom-style', 'border-bottom-color',
              'box-shadow', 'font-family', 'font-weight', 'letter-spacing',
            ]),
            thLast: read('.site-table thead th:last-child', ['box-shadow']),
            td: read('.site-table tbody tr:not([aria-hidden="true"]) td.site-name', [
              'border-bottom-width', 'border-bottom-style', 'border-bottom-color', 'box-shadow',
            ]),
            tdLast: read('.site-table tbody tr:not([aria-hidden="true"]) td:last-child', ['box-shadow']),
            spacerShadow: spacer ? getComputedStyle(spacer).boxShadow : null,
            nameText: read('.site-table tbody tr:not([aria-hidden="true"]) .name-text', ['font-weight']),
            linkText: read('.site-table tbody tr:not([aria-hidden="true"]) .link-text', ['font-family']),
            checkTime: read('.site-table tbody tr:not([aria-hidden="true"]) .check-time', ['font-family']),
            chip: read('.site-table tbody tr:not([aria-hidden="true"]) .tags-cell .chip', [
              'background-color', 'color', 'border-top-width', 'border-top-style', 'border-top-color',
              'border-radius', 'padding-left', 'padding-right', 'box-shadow', 'font-family',
            ]),
            statusbar: read('.statusbar', [
              'background-color', 'border-top-width', 'border-top-style', 'border-top-color', 'font-family',
            ]),
          }
        })

        if (palette === 'ink') {
          expect(base.titlebar['background-color'], tag).toBe(c('bg'))
          expect(base.titlebar['border-bottom-width'], tag).toBe('2px')
          expect(base.titlebar['border-bottom-style'], tag).toBe('solid')
          expect(base.titlebar['border-bottom-color'], tag).toBe(c('fg'))
          expect(base.mark['border-radius'], tag).toBe('0px')
          expect(base.brand['letter-spacing'], tag).not.toBe('normal')
          expect(parseFloat(base.brand['letter-spacing']), tag).toBeGreaterThanOrEqual(1.5)
          expect(base.btns['border-left-width'], tag).toBe('1px')
          expect(base.btns['border-left-style'], tag).toBe('solid')
          expect(base.btns['color'], tag).toBe(c('fg'))
          expect(base.topbar['border-bottom-width'], tag).toBe('1px')
          expect(base.topbar['border-bottom-style'], tag).toBe('solid')
          expect(base.topbar['border-bottom-color'], tag).toBe(c('fg'))
          expect(base.search['background-color'], tag).toBe('rgba(0, 0, 0, 0)')
          mono(base.search['font-family'])
          expect(base.searchBorder['border-top-width'], tag).toBe('1px')
          expect(base.searchBorder['border-top-style'], tag).toBe('solid')
          expect(base.searchBorder['border-top-color'], tag).toBe(c('fg'))
          expect(base.searchBorder['border-radius'], tag).toBe('0px')
          expect(base.topbarBtn['border-radius'], tag).toBe('0px')
          expect(base.topbarBtn['border-top-width'], tag).toBe('1px')
          expect(base.topbarBtn['border-top-style'], tag).toBe('solid')
          expect(base.topbarBtn['border-top-color'], tag).toBe(c('fg'))
          expect(base.topbarBtn['background-color'], tag).toBe('rgba(0, 0, 0, 0)')
          expect(base.addBtn['border-radius'], tag).toBe('0px')
          expect(base.addBtn['border-top-width'], tag).toBe('1px')
          expect(base.addBtn['border-top-style'], tag).toBe('solid')
          expect(base.addBtn['border-top-color'], tag).toBe(c('fg'))
          expect(base.addMain['font-weight'], tag).toBe('700')
          expect(base.sideRow['border-radius'], tag).toBe('0px')
          expect(base.groupLabel['color'], tag).toBe(c('railText'))
          expect(base.groupLabel['font-weight'], tag).toBe('700')
          expect(base.groupLabel['letter-spacing'], tag).not.toBe('normal')
          expect(base.tagChip['background-color'], tag).toBe('rgba(0, 0, 0, 0)')
          expect(base.tagChip['border-radius'], tag).toBe('0px')
          expect(base.tagChip['border-top-width'], tag).toBe('1px')
          expect(base.tagChip['box-shadow'], tag).toBe('none')
          expect(base.tagChip['color'], tag).toBe(c('railText'))
          expect(base.th['background-color'], tag).toBe(c('bg'))
          expect(base.th['color'], tag).toBe(c('fg'))
          // 1.5px 在 DPR=1 下会被 Chromium 取整为 1px
          expect(['1px', '1.5px'], tag).toContain(base.th['border-bottom-width'])
          expect(base.th['border-bottom-style'], tag).toBe('solid')
          expect(base.th['border-bottom-color'], tag).toBe(c('fg'))
          expect(base.th['font-weight'], tag).toBe('700')
          expect(base.th['letter-spacing'], tag).not.toBe('normal')
          expect(base.td['border-bottom-width'], tag).toBe('1px')
          expect(base.td['border-bottom-style'], tag).toBe('solid')
          expect(base.td['border-bottom-color'], tag).toBe(c('line'))
          expect(base.nameText['font-weight'], tag).toBe('700')
          mono(base.linkText['font-family'])
          mono(base.checkTime['font-family'])
          mono(base.statusbar['font-family'])
          expect(base.chip['background-color'], tag).toBe('rgba(0, 0, 0, 0)')
          expect(base.chip['color'], tag).toBe(c('tagInk'))
          expect(base.chip['border-radius'], tag).toBe('0px')
          expect(base.chip['border-top-width'], tag).toBe('1px')
          expect(base.chip['padding-left'], tag).toBe('5px')
          expect(base.chip['padding-right'], tag).toBe('5px')
          expect(base.chip['box-shadow'], tag).toBe('none')
          expect(base.statusbar['background-color'], tag).toBe(c('bg'))
          expect(base.statusbar['border-top-width'], tag).toBe('1px')
          expect(base.statusbar['border-top-style'], tag).toBe('solid')
          expect(base.statusbar['border-top-color'], tag).toBe(c('fg'))
        } else if (palette === 'steel') {
          expect(base.titlebar['background-color'], tag).toBe(c('rail'))
          expect(base.titlebar['border-bottom-width'], tag).toBe('2px')
          expect(base.titlebar['border-bottom-style'], tag).toBe('solid')
          expect(base.titlebar['border-bottom-color'], tag).toBe(c('line'))
          expect(base.mark['border-radius'], tag).toBe('0px')
          expect(base.brand['font-weight'], tag).toBe('800')
          expect(base.brand['letter-spacing'], tag).not.toBe('normal')
          expect(parseFloat(base.brand['letter-spacing']), tag).toBeGreaterThanOrEqual(2)
          expect(base.btns['border-left-width'], tag).toBe('1px')
          expect(base.btns['border-left-style'], tag).toBe('solid')
          expect(base.btns['color'], tag).toBe(c('railText'))
          expect(base.topbar['border-bottom-width'], tag).toBe('2px')
          expect(base.topbar['border-bottom-style'], tag).toBe('solid')
          expect(base.topbar['border-bottom-color'], tag).toBe(c('line'))
          expect(base.search['background-color'], tag).toBe(c('side'))
          mono(base.search['font-family'])
          expect(base.searchBorder['border-top-width'], tag).toBe('1px')
          expect(base.searchBorder['border-top-style'], tag).toBe('solid')
          expect(base.searchBorder['border-top-color'], tag).toBe(c('line'))
          expect(base.searchBorder['border-radius'], tag).toBe('0px')
          expect(base.topbarBtn['border-radius'], tag).toBe('0px')
          expect(base.topbarBtn['border-top-width'], tag).toBe('1px')
          expect(base.topbarBtn['border-top-style'], tag).toBe('solid')
          expect(base.topbarBtn['border-top-color'], tag).toBe(c('line'))
          expect(base.topbarBtn['background-color'], tag).toBe(c('side'))
          expect(base.addBtn['border-radius'], tag).toBe('0px')
          expect(base.addBtn['border-top-width'], tag).toBe('1px')
          expect(base.addBtn['border-top-style'], tag).toBe('solid')
          expect(base.addBtn['border-top-color'], tag).toBe(c('fg'))
          expectTranslucentShadow(base.addBtn['box-shadow'], '2px')
          mono(base.addBtn['font-family'])
          expect(base.addBtn['font-weight'], tag).toBe('700')
          expect(base.sideRow['border-radius'], tag).toBe('0px')
          mono(base.groupLabel['font-family'])
          expect(base.groupLabel['color'], tag).toBe(c('railMuted'))
          expect(base.groupBefore['content'], tag).toContain('//')
          expect(base.tagChip['background-color'], tag).toBe('rgba(0, 0, 0, 0)')
          expect(base.tagChip['border-radius'], tag).toBe('0px')
          expect(base.tagChip['border-top-width'], tag).toBe('1px')
          expect(base.tagChip['box-shadow'], tag).toBe('none')
          mono(base.tagChip['font-family'])
          expect(base.th['background-color'], tag).toBe(c('side'))
          expect(base.th['border-bottom-width'], tag).toBe('2px')
          expect(base.th['border-bottom-style'], tag).toBe('solid')
          expect(base.th['border-bottom-color'], tag).toBe(c('line'))
          mono(base.th['font-family'])
          expect(base.th['letter-spacing'], tag).not.toBe('normal')
          expect(insetCount(base.th['box-shadow']), tag).toBe(2)
          expect(insetCount(base.thLast['box-shadow']), tag).toBe(1)
          expect(insetCount(base.td['box-shadow']), tag).toBe(2)
          expect(insetCount(base.tdLast['box-shadow']), tag).toBe(1)
          if (base.spacerShadow !== null) expect(base.spacerShadow, tag).toBe('none')
          mono(base.linkText['font-family'])
          mono(base.checkTime['font-family'])
          mono(base.statusbar['font-family'])
          expect(base.chip['background-color'], tag).toBe(c('tag'))
          expect(base.chip['color'], tag).toBe(c('tagInk'))
          expect(base.chip['border-radius'], tag).toBe('0px')
          expect(base.chip['border-top-width'], tag).toBe('1px')
          mono(base.chip['font-family'])
          expect(base.chip['padding-left'], tag).toBe('5px')
          expect(base.chip['padding-right'], tag).toBe('5px')
          expect(base.chip['box-shadow'], tag).toBe('none')
          expect(base.statusbar['background-color'], tag).toBe(c('side'))
          expect(base.statusbar['border-top-width'], tag).toBe('2px')
          expect(base.statusbar['border-top-style'], tag).toBe('solid')
          expect(base.statusbar['border-top-color'], tag).toBe(c('line'))
        } else if (palette === 'moss') {
          expect(base.titlebar['background-color'], tag).toBe(c('bg'))
          expect(base.titlebar['border-bottom-width'], tag).toBe('1px')
          expect(base.titlebar['border-bottom-style'], tag).toBe('solid')
          expect(base.titlebar['border-bottom-color'], tag).toBe(c('line'))
          expect(base.mark['border-radius'], tag).toBe('4px')
          expect(base.topbar['border-bottom-width'], tag).toBe('1px')
          expect(base.topbar['border-bottom-style'], tag).toBe('solid')
          expect(base.topbar['border-bottom-color'], tag).toBe(c('line'))
          expect(base.search['background-color'], tag).toBe(c('side'))
          expect(base.searchBorder['border-top-width'], tag).toBe('1px')
          expect(base.searchBorder['border-top-style'], tag).toBe('solid')
          expect(base.searchBorder['border-top-color'], tag).toBe(c('line'))
          expect(base.topbarBtn['background-color'], tag).toBe(c('bg'))
          expect(base.topbarBtn['border-top-width'], tag).toBe('1px')
          expect(base.topbarBtn['border-top-style'], tag).toBe('solid')
          expect(base.topbarBtn['border-top-color'], tag).toBe(c('line'))
          // 分段按钮内侧圆角保持 0，主按钮左上/左下外圆角为 4px
          expect(base.addBtn['border-radius'].split(' ')[0], tag).toBe('4px')
          expectTranslucentShadow(base.addBtn['box-shadow'], '2px')
          expect(base.sideRow['border-radius'], tag).toBe('4px')
          expectVisibleBackground(base.tagChip['background-color'])
          expect(base.tagChip['background-color'], tag).not.toBe(c('rail'))
          expect(base.tagChip['color'], tag).toBe(c('tagInk'))
          expect(base.tagChip['border-radius'], tag).toBe('3px')
          expect(base.tagChip['box-shadow'], tag).toBe('none')
          expect(base.th['background-color'], tag).toBe('rgba(0, 0, 0, 0)')
          expect(base.th['border-bottom-width'], tag).toBe('1px')
          expect(base.th['border-bottom-style'], tag).toBe('solid')
          expect(base.th['border-bottom-color'], tag).toBe(c('line'))
          expect(base.th['box-shadow'], tag).toContain('inset')
          expectTranslucentShadow(base.th['box-shadow'], '2px')
          expect(base.th['letter-spacing'], tag).not.toBe('normal')
          expect(base.td['border-bottom-width'], tag).toBe('1px')
          expect(base.td['border-bottom-style'], tag).toBe('solid')
          expect(base.td['border-bottom-color'], tag).toBe(c('line'))
          notMono(base.linkText['font-family'])
          expect(base.linkText['font-family'], tag).toContain('Segoe UI')
          expect(base.chip['background-color'], tag).toBe(c('tag'))
          expect(base.chip['color'], tag).toBe(c('tagInk'))
          expect(base.chip['border-radius'], tag).toBe('3px')
          expect(base.chip['border-top-width'], tag).toBe('0px')
          expect(base.chip['padding-left'], tag).toBe('7px')
          expect(base.chip['padding-right'], tag).toBe('7px')
          expect(base.chip['box-shadow'], tag).toBe('none')
          expect(base.statusbar['background-color'], tag).toBe(c('side'))
          notMono(base.statusbar['font-family'])
        } else {
          expect(base.sidebar['background-image'], tag).toContain('linear-gradient')
          expect((base.sidebar['background-image'].match(/linear-gradient/g) ?? []).length, tag).toBeGreaterThanOrEqual(2)
          expect(base.sidebar['background-size'].split(',').map(v => v.trim()), tag).toEqual(['14px 14px', '14px 14px'])
          expect(base.titlebar['background-color'], tag).toBe(c('side'))
          expect(base.titlebar['border-bottom-width'], tag).toBe('1px')
          expect(base.titlebar['border-bottom-style'], tag).toBe('solid')
          expect(base.titlebar['border-bottom-color'], tag).toBe(c('line'))
          expect(base.mark['border-radius'], tag).toBe('2px')
          expect(base.topbar['background-color'], tag).toBe(c('bg'))
          expect(base.topbar['border-bottom-width'], tag).toBe('1px')
          expect(base.topbar['border-bottom-style'], tag).toBe('solid')
          expect(base.topbar['border-bottom-color'], tag).toBe(c('line'))
          expect(base.search['background-color'], tag).toBe(c('side'))
          expect(base.search['border-radius'], tag).toBe('3px')
          mono(base.search['font-family'])
          expect(base.searchBorder['border-top-width'], tag).toBe('1px')
          expect(base.searchBorder['border-top-style'], tag).toBe('solid')
          expect(base.searchBorder['border-radius'], tag).toBe('3px')
          expect(base.topbarBtn['border-radius'], tag).toBe('3px')
          expect(base.topbarBtn['border-top-width'], tag).toBe('1px')
          expect(base.topbarBtn['border-top-style'], tag).toBe('solid')
          expect(base.topbarBtn['background-color'], tag).toBe(c('side'))
          expect(base.addBtn['border-radius'], tag).toBe('3px')
          expectTranslucentShadow(base.addBtn['box-shadow'], '2px')
          expect(base.sideRow['border-radius'], tag).toBe('3px')
          mono(base.cnt['font-family'])
          mono(base.groupLabel['font-family'])
          expect(base.groupLabel['letter-spacing'], tag).not.toBe('normal')
          expect(base.groupLabel['color'], tag).toBe(c('railMuted'))
          expectVisibleBackground(base.tagChip['background-color'])
          expect(base.tagChip['color'], tag).toBe(c('railText'))
          expect(base.tagChip['border-radius'], tag).toBe('2px')
          expect(base.tagChip['border-top-width'], tag).toBe('1px')
          expect(base.tagChip['box-shadow'], tag).toBe('none')
          expect(base.th['background-color'], tag).toBe('rgba(0, 0, 0, 0)')
          expect(base.th['border-bottom-style'], tag).toBe('double')
          expect(base.th['border-bottom-width'], tag).toBe('3px')
          mono(base.th['font-family'])
          expect(base.th['letter-spacing'], tag).not.toBe('normal')
          expect(base.td['border-bottom-width'], tag).toBe('1px')
          expect(base.td['border-bottom-style'], tag).toBe('dotted')
          mono(base.linkText['font-family'])
          mono(base.checkTime['font-family'])
          mono(base.statusbar['font-family'])
          expect(base.chip['background-color'], tag).toBe(c('tag'))
          expect(base.chip['color'], tag).toBe(c('tagInk'))
          expect(base.chip['border-radius'], tag).toBe('2px')
          expect(base.chip['border-top-width'], tag).toBe('1px')
          expect(base.chip['padding-left'], tag).toBe('6px')
          expect(base.chip['padding-right'], tag).toBe('6px')
          expect(base.chip['box-shadow'], tag).toBe('none')
          expect(base.statusbar['background-color'], tag).toBe(c('side'))
        }

        // 侧栏标签激活态（反白）
        await page.locator('.sidebar .tag-chip').first().click()
        await expect(page.locator('.sidebar .tag-chip.active').first()).toBeVisible()
        const activeTag = await page.locator('.sidebar .tag-chip.active').first().evaluate(el => {
          const cs = getComputedStyle(el)
          return { background: cs.backgroundColor, color: cs.color, borderColor: cs.borderTopColor }
        })
        expect(activeTag.background, `${tag} active tag bg`).toBe(c('railActive'))
        expect(activeTag.color, `${tag} active tag color`).toBe(c('railInk'))
        if (palette !== 'moss') expect(activeTag.borderColor, `${tag} active tag border`).toBe(c('railActive'))
        // 快捷标签是筛选而非视图：再点同一标签清除后回到全部网站
        await page.locator('.sidebar .tag-chip.active').first().click()
        await expect(page.locator('.site-table tbody tr:not([aria-hidden="true"])')).toHaveCount(4)

        // 选中行：主题特定的站名、标签或行底色/左沿
        const row = page.locator('.site-table tbody tr:not([aria-hidden="true"])').first()
        await row.click()
        await expect(row).toHaveClass(/row-selected/)
        const selected = await row.evaluate(el => {
          const tr = el as HTMLElement
          const cs = getComputedStyle(tr)
          const name = tr.querySelector('.name-text') as HTMLElement
          const chip = tr.querySelector('.tags-cell .chip') as HTMLElement
          const nameCs = getComputedStyle(name)
          const chipCs = getComputedStyle(chip)
          return {
            background: cs.backgroundColor,
            boxShadow: cs.boxShadow,
            nameColor: nameCs.color,
            nameWeight: nameCs.fontWeight,
            nameDecoration: nameCs.textDecorationLine,
            chipColor: chipCs.color,
          }
        })
        if (palette === 'ink') {
          expect(selected.nameDecoration, tag).toContain('underline')
          expect(selected.chipColor, tag).toBe(c('fg'))
        } else if (palette === 'steel') {
          expect(selected.background, tag).toBe(c('soft'))
          expect(selected.boxShadow, tag).toContain('4px')
          expect(selected.boxShadow, tag).toContain('inset')
          expect(selected.boxShadow, tag).toContain(c('p'))
        } else {
          expect(selected.nameColor, tag).toBe(c('p'))
          expect(selected.nameWeight, tag).toBe('700')
        }
        await page.locator('.batch-cancel').click()
        await expect(page.locator('.site-table tbody tr.row-selected')).toHaveCount(0)
      }
    })
  }

  test('900×600 and 1200×800 keep themed table, sidebar and settings usable', async ({ page }) => {
    await boot(page)
    await applyAppearance(page, 'iris', 'light')
    for (const [width, height] of [[900, 600], [1200, 800]] as const) {
      await page.setViewportSize({ width, height })
      await expect(page.locator('.sidebar')).toBeVisible()
      await expect(page.locator('.site-table tbody tr:not([aria-hidden="true"])').first()).toBeVisible()
      const metrics = await page.evaluate(() => {
        const sidebar = document.querySelector('.sidebar')!.getBoundingClientRect()
        const table = document.querySelector('.site-table')!.getBoundingClientRect()
        const topbar = document.querySelector('.topbar')!.getBoundingClientRect()
        return {
          sidebarWidth: sidebar.width,
          tableWidth: table.width,
          topbarHeight: topbar.height,
          viewportWidth: window.innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
        }
      })
      expect(metrics.sidebarWidth).toBeGreaterThan(120)
      expect(metrics.tableWidth).toBeGreaterThan(300)
      expect(metrics.topbarHeight).toBeGreaterThan(30)
      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.viewportWidth)
      await screenshot(page, `viewport-${width}x${height}-iris-light`)
    }
    await page.setViewportSize({ width: 900, height: 600 })
    await openSettings(page)
    await page.locator('[data-testid="settings-tab-check"]').click()
    const settingsMetrics = await page.evaluate(() => {
      const modal = document.querySelector('[data-testid="modal-settings"]')!.getBoundingClientRect()
      const nav = document.querySelector('.settings-nav')!.getBoundingClientRect()
      const content = document.querySelector('[data-testid="settings-content"]') as HTMLElement
      content.scrollTop = content.scrollHeight
      return {
        modalWidth: modal.width,
        modalHeight: modal.height,
        navWidth: nav.width,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        scrollable: content.scrollHeight > content.clientHeight,
        scrollTop: content.scrollTop,
      }
    })
    expect(settingsMetrics.modalWidth).toBeLessThanOrEqual(settingsMetrics.viewportWidth * 0.92 + 1)
    expect(settingsMetrics.modalHeight).toBeLessThanOrEqual(settingsMetrics.viewportHeight * 0.9 + 1)
    expect(Math.abs(settingsMetrics.navWidth - 168)).toBeLessThanOrEqual(1)
    expect(settingsMetrics.scrollable).toBe(true)
    expect(settingsMetrics.scrollTop).toBeGreaterThan(0)
    await screenshot(page, 'viewport-900x600-settings-scroll')
    await closeSettingsWithEsc(page)

    await page.setViewportSize({ width: 1200, height: 800 })
    await openSettings(page)
    await expect(page.locator('[data-testid="appearance-pane"]')).toBeVisible()
    await screenshot(page, 'viewport-1200x800-iris-light-settings')
    await closeSettingsWithEsc(page)
  })

  test('新主题在 900×600 与 1200×800 下可用，八卡设置页不遮挡 footer', async ({ page }) => {
    test.setTimeout(240_000)
    await boot(page)

    const assertLayout = async (width: number, height: number, label: string) => {
      await expect(page.locator('.sidebar')).toBeVisible()
      await expect(page.locator('.site-table tbody tr:not([aria-hidden="true"])').first()).toBeVisible()
      await expect(page.locator('.topbar')).toBeVisible()
      await expect(page.locator('.statusbar')).toBeVisible()
      const metrics = await page.evaluate(() => {
        const sidebar = document.querySelector('.sidebar')!.getBoundingClientRect()
        const table = document.querySelector('.site-table')!.getBoundingClientRect()
        const topbar = document.querySelector('.topbar') as HTMLElement
        return {
          sidebarWidth: sidebar.width,
          tableWidth: table.width,
          docScrollWidth: document.documentElement.scrollWidth,
          viewportWidth: window.innerWidth,
          topbarScrollWidth: topbar.scrollWidth,
          topbarClientWidth: topbar.clientWidth,
        }
      })
      expect(metrics.sidebarWidth, label).toBeGreaterThan(120)
      expect(metrics.tableWidth, label).toBeGreaterThan(300)
      expect(metrics.docScrollWidth, label).toBeLessThanOrEqual(metrics.viewportWidth + 1)
      expect(metrics.topbarScrollWidth, label).toBeLessThanOrEqual(metrics.topbarClientWidth + 1)
      await screenshot(page, `viewport-${width}x${height}-${label}`)
    }

    const assertSettingsFooter = async (width: number, height: number, label: string) => {
      await page.setViewportSize({ width, height })
      await openSettings(page)
      await page.click('[data-testid="settings-tab-theme"]')
      await expect(page.locator('[data-testid="appearance-pane"]')).toBeVisible()
      await expect(page.locator('.theme-card-name')).toHaveCount(8)
      const content = page.locator('[data-testid="settings-content"]')
      const lastCard = page.locator('[data-testid="theme-card-blueprint"]')
      await content.evaluate(el => { el.scrollTop = el.scrollHeight })
      await expect(lastCard.locator('.theme-card-name')).toBeInViewport({ ratio: 1 })
      const clipped = await lastCard.locator('.theme-card-name').evaluate(el => el.scrollWidth > el.clientWidth + 1)
      expect(clipped, label).toBe(false)
      await expect(page.locator('[data-testid="btn-apply-appearance"]')).toBeInViewport({ ratio: 1 })
      await expect(page.locator('[data-testid="btn-cancel-appearance"]')).toBeInViewport({ ratio: 1 })
      await screenshot(page, `settings-${width}x${height}-${label}`)
      await closeSettingsWithEsc(page)
    }

    for (const palette of ['ink', 'steel', 'moss', 'blueprint'] as ThemeId[]) {
      for (const mode of ['light', 'dark'] as Mode[]) {
        const label = `${palette}-${mode}`
        await page.setViewportSize({ width: 900, height: 600 })
        await applyAppearance(page, palette, mode)
        await assertLayout(900, 600, label)
        await assertSettingsFooter(900, 600, label)
        await page.setViewportSize({ width: 1200, height: 800 })
        await assertLayout(1200, 800, label)
        await assertSettingsFooter(1200, 800, label)
      }
    }
  })
})
