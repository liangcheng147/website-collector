// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest'
import {
  PALETTES,
  THEME_IDS,
  DEFAULT_PALETTE_ID,
  LEGACY_PALETTE_MAP,
  STATUS_TOKENS,
  normalizePaletteId,
  getPalette,
  type ThemeTokens,
} from './palettes'
import { getShellTokens } from './tokens'
import { buildThemeOverrides, applyShellVars, mixHex, resolveTheme } from './index'

const HEX = /^#[0-9a-f]{6}$/
const TOKEN_KEYS: (keyof ThemeTokens)[] = [
  'bg', 'side', 'fg', 'mut', 'line', 'hover', 'p', 'on', 'soft',
  'rail', 'railText', 'railMuted', 'railHover', 'railActive', 'railInk',
  'tag', 'tagInk', 'desk',
]

describe('palettes', () => {
  it('有 8 套主题且 id 唯一，默认 graphite', () => {
    expect(PALETTES).toHaveLength(8)
    expect(PALETTES.map(p => p.id)).toEqual([...THEME_IDS])
    expect(new Set(PALETTES.map(p => p.id)).size).toBe(8)
    expect(DEFAULT_PALETTE_ID).toBe('graphite')
    expect(PALETTES[0].id).toBe('graphite')
  })

  it('主色与圆角符合主题参数', () => {
    const expected: Record<string, { p: [string, string]; radius: number; chip: number }> = {
      graphite: { p: ['#006f66', '#56d5c3'], radius: 6, chip: 4 },
      harbor: { p: ['#2658bf', '#91b9ff'], radius: 5, chip: 4 },
      paper: { p: ['#365f46', '#a6d3a6'], radius: 4, chip: 3 },
      iris: { p: ['#6546b5', '#c3aaff'], radius: 9, chip: 16 },
      ink: { p: ['#141413', '#f0f0e9'], radius: 2, chip: 2 },
      steel: { p: ['#27363f', '#c2d3dc'], radius: 0, chip: 0 },
      moss: { p: ['#4c6328', '#b9cf82'], radius: 4, chip: 3 },
      blueprint: { p: ['#1b4f7a', '#8fd3f4'], radius: 3, chip: 2 },
    }
    for (const p of PALETTES) {
      expect(p.light.p).toBe(expected[p.id].p[0])
      expect(p.dark.p).toBe(expected[p.id].p[1])
      expect(p.radius).toBe(expected[p.id].radius)
      expect(p.chip).toBe(expected[p.id].chip)
      expect(p.name).toBeTruthy()
      expect(p.caption).toBeTruthy()
    }
  })

  it('新主题名称、文案和 token 与批准预览一致', () => {
    const expected = [
      {
        id: 'ink',
        name: '铅印',
        caption: '黑白印刷：不加彩色主色，用字重、细线和反白侧栏选中区分层级，彩色只留给状态。',
        radius: 2,
        chip: 2,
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
      {
        id: 'steel',
        name: '钢构',
        caption: '工业硬边：全直角、满格线表格、硬投影按钮与等宽数字，像一张工单。',
        radius: 0,
        chip: 0,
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
      {
        id: 'moss',
        name: '苔墨',
        caption: '橄榄苔绿：冷白纸面配深苔绿主色，2px 苔绿表头线、轻投影与方正微圆角，安静克制。',
        radius: 4,
        chip: 3,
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
      {
        id: 'blueprint',
        name: '蓝晒',
        caption: '蓝晒图纸：冰白底配青蓝主色，侧栏淡坐标网格、双线表头与点状行线，清透工整。',
        radius: 3,
        chip: 2,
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
    ]
    for (const palette of expected) {
      expect(getPalette(palette.id)).toEqual(palette)
    }
    expect(getPalette('blueprint').light.railMuted).toBe('#546b7f')
  })

  it('每套主题明暗全部 token 都是合法十六进制', () => {
    for (const p of PALETTES) {
      for (const mode of ['light', 'dark'] as const) {
        for (const key of TOKEN_KEYS) {
          expect(p[mode][key], `${p.id}.${mode}.${key}`).toMatch(HEX)
        }
      }
    }
  })

  it('旧 11 套色板 ID 映射到新主题', () => {
    expect(LEGACY_PALETTE_MAP).toEqual({
      teal: 'graphite', slate: 'graphite',
      ocean: 'harbor', sky: 'harbor', indigo: 'harbor',
      amber: 'paper', stone: 'paper', emerald: 'paper',
      violet: 'iris', rose: 'iris', plum: 'iris',
    })
    expect(Object.keys(LEGACY_PALETTE_MAP)).toHaveLength(11)
    for (const [legacy, target] of Object.entries(LEGACY_PALETTE_MAP)) {
      expect(normalizePaletteId(legacy)).toBe(target)
      expect(getPalette(legacy).id).toBe(target)
    }
  })

  it('新主题 ID 原样读取，未知/空值回退 graphite', () => {
    for (const id of THEME_IDS) {
      expect(normalizePaletteId(id)).toBe(id)
      expect(getPalette(id).id).toBe(id)
    }
    expect(normalizePaletteId(' paper ')).toBe('paper')
    expect(normalizePaletteId('OCEAN')).toBe('harbor')
    expect(normalizePaletteId('nope')).toBe('graphite')
    expect(normalizePaletteId('')).toBe('graphite')
    expect(normalizePaletteId(null)).toBe('graphite')
    expect(normalizePaletteId(undefined)).toBe('graphite')
    expect(getPalette('nope').id).toBe('graphite')
  })

  it('语义状态色明暗各自成套', () => {
    expect(STATUS_TOKENS.light).toEqual({
      ok: '#18805c', restricted: '#45629e', error: '#935c06', dead: '#b8313b', star: '#da9417',
    })
    expect(STATUS_TOKENS.dark).toEqual({
      ok: '#60c599', restricted: '#97baf9', error: '#efb748', dead: '#ff8585', star: '#efb748',
    })
    for (const mode of ['light', 'dark'] as const) {
      for (const value of Object.values(STATUS_TOKENS[mode])) expect(value).toMatch(HEX)
    }
  })

  it('普通文本、侧栏、标签与主按钮文字对比度均 ≥ 4.5:1', () => {
    const luminance = (hex: string) => {
      const n = parseInt(hex.slice(1), 16)
      const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => {
        const c = v / 255
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
    }
    const contrast = (a: string, b: string) => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
      return (hi + 0.05) / (lo + 0.05)
    }
    for (const p of PALETTES) {
      for (const mode of ['light', 'dark'] as const) {
        const t = p[mode]
        const pairs: [string, string, string][] = [
          ['fg/bg', t.fg, t.bg],
          ['fg/side', t.fg, t.side],
          ['fg/soft', t.fg, t.soft],
          ['mut/bg', t.mut, t.bg],
          ['mut/side', t.mut, t.side],
          ['railText/rail', t.railText, t.rail],
          ['railMuted/rail', t.railMuted, t.rail],
          ['railInk/railActive', t.railInk, t.railActive],
          ['tagInk/tag', t.tagInk, t.tag],
          ['on/p', t.on, t.p],
        ]
        for (const [name, fg, bg] of pairs) {
          expect(contrast(fg, bg), `${p.id}.${mode} ${name}`).toBeGreaterThanOrEqual(4.5)
        }
      }
    }
  })
})

describe('getShellTokens', () => {
  it('中性色、侧栏和标签都随主题变化', () => {
    const lights = PALETTES.map(p => getShellTokens(p, false).neutral)
    expect(new Set(lights.map(n => n.bg)).size).toBeGreaterThanOrEqual(2)
    expect(lights[2].bg).not.toBe(lights[0].bg)
    expect(new Set(lights.map(n => n.side)).size).toBe(8)
    expect(new Set(lights.map(n => n.rail)).size).toBe(8)
    expect(new Set(lights.map(n => n.railText)).size).toBe(8)
    expect(new Set(lights.map(n => n.tag)).size).toBe(8)
    expect(new Set(lights.map(n => n.tagInk)).size).toBe(8)
    expect(new Set(lights.map(n => n.p)).size).toBe(8)
    const graphite = getPalette('graphite')
    expect(getShellTokens(graphite, false).neutral).toEqual(graphite.light)
    expect(getShellTokens(graphite, true).neutral).toEqual(graphite.dark)
  })

  it('每套主题明暗不同且 status/semantic 正确派生', () => {
    for (const p of PALETTES) {
      const light = getShellTokens(p, false)
      const dark = getShellTokens(p, true)
      expect(light.neutral.bg).not.toBe(dark.neutral.bg)
      expect(light.status).toEqual(STATUS_TOKENS.light)
      expect(dark.status).toEqual(STATUS_TOKENS.dark)
      expect(dark.semantic.dead).toBe(STATUS_TOKENS.dark.dead)
      expect(light.semantic.pending).toBe(p.light.mut)
      expect(dark.semantic.pending).toBe(p.dark.mut)
      expect(light.semantic.dangerBg).toMatch(HEX)
      expect(dark.semantic.dangerBorder).toMatch(HEX)
    }
  })
})

describe('buildThemeOverrides', () => {
  it('每套主题在两种模式下产出对应主色、圆角与控件尺寸', () => {
    for (const p of PALETTES) {
      for (const dark of [false, true]) {
        const t = p[dark ? 'dark' : 'light']
        const o = buildThemeOverrides(p, dark)
        expect(o.common?.primaryColor).toBe(t.p)
        expect(o.common?.textColorBase).toBe(t.fg)
        expect(o.common?.borderRadius).toBe(`${p.radius}px`)
        expect(o.Dialog?.borderRadius).toBe(`${p.radius + 4}px`)
        expect(o.Card?.borderRadius).toBe(`${p.radius + 4}px`)
        expect(o.Popover?.borderRadius).toBe(`${p.radius + 4}px`)
        expect(o.Dialog?.titleFontSize).toBe('17px')
        expect(o.Dialog?.titleFontWeight).toBe('700')
        expect(o.Button?.heightMedium).toBe('32px')
        expect(o.Input?.heightMedium).toBe('34px')
        expect(o.Tag?.borderRadius).toBe(`${p.chip}px`)
        // 下拉菜单沿用 Naive 默认最大高度，不能被压成控件高度
        expect(o.InternalSelectMenu?.height).toBeUndefined()
      }
    }
  })

  it('主按钮悬停向 fg 混 10%，焦点环为 2px 主色', () => {
    for (const p of PALETTES) {
      for (const dark of [false, true]) {
        const t = p[dark ? 'dark' : 'light']
        const o = buildThemeOverrides(p, dark)
        expect(o.common?.primaryColorHover).toBe(mixHex(t.p, t.fg, 0.1))
        expect(o.Button?.colorHoverPrimary).toBe(mixHex(t.p, t.fg, 0.1))
        expect(o.Button?.colorFocusPrimary).toBe(mixHex(t.p, t.fg, 0.1))
        expect(o.Input?.boxShadowFocus).toBe(`0 0 0 2px color-mix(in srgb, ${t.p} 12%, transparent)`)
        expect(o.Checkbox?.boxShadowFocus).toBe(`0 0 0 2px ${t.p}`)
      }
    }
  })

  it('标签、复选框与危险操作具有非颜色之外的边框/焦点提示', () => {
    const o = buildThemeOverrides(getPalette('paper'), false)
    expect(o.Checkbox?.boxShadowFocus).toContain('2px')
    expect(o.Checkbox?.borderChecked).toContain('#365f46')
    expect(o.Button?.borderError).toContain(STATUS_TOKENS.light.dead)
    expect(o.Button?.colorError).toBe(STATUS_TOKENS.light.dead)
    expect(o.Tag?.border).toContain('1px solid')
  })
})

describe('applyShellVars', () => {
  it('写入主题全部 tokens、语义别名与圆角', () => {
    const harbor = getPalette('harbor')
    applyShellVars(harbor, true)
    const style = document.documentElement.style
    const expected: Record<string, string> = {
      '--bg': harbor.dark.bg,
      '--side': harbor.dark.side,
      '--fg': harbor.dark.fg,
      '--mut': harbor.dark.mut,
      '--line': harbor.dark.line,
      '--hover': harbor.dark.hover,
      '--p': harbor.dark.p,
      '--on': harbor.dark.on,
      '--soft': harbor.dark.soft,
      '--rail': harbor.dark.rail,
      '--rail-text': harbor.dark.railText,
      '--rail-muted': harbor.dark.railMuted,
      '--rail-hover': harbor.dark.railHover,
      '--rail-active': harbor.dark.railActive,
      '--rail-ink': harbor.dark.railInk,
      '--tag': harbor.dark.tag,
      '--tag-ink': harbor.dark.tagInk,
      '--desk': harbor.dark.desk,
      '--status-ok': STATUS_TOKENS.dark.ok,
      '--status-restricted': STATUS_TOKENS.dark.restricted,
      '--status-error': STATUS_TOKENS.dark.error,
      '--status-dead': STATUS_TOKENS.dark.dead,
      '--status-star': STATUS_TOKENS.dark.star,
      '--primary': harbor.dark.p,
      '--on-primary': harbor.dark.on,
      '--primary-t': harbor.dark.soft,
      '--text': harbor.dark.fg,
      '--text-2': harbor.dark.mut,
      '--border': harbor.dark.line,
      '--radius-control': '5px',
      '--radius-overlay': '9px',
      '--radius-chip': '4px',
      '--radius-sm': '3px',
    }
    for (const [name, value] of Object.entries(expected)) {
      expect(style.getPropertyValue(name).trim(), name).toBe(value)
    }
    expect(style.getPropertyValue('--ring').trim()).toBe(`0 0 0 2px ${harbor.dark.p}`)
    expect(style.getPropertyValue('--primary-w').trim()).toBe(mixHex(harbor.dark.p, harbor.dark.fg, 0.1))
  })

  it('连续切换主题和明暗不残留上一个主题的值', () => {
    const graphite = getPalette('graphite')
    const iris = getPalette('iris')
    applyShellVars(graphite, false)
    applyShellVars(iris, true)
    const style = document.documentElement.style
    expect(style.getPropertyValue('--bg').trim()).toBe(iris.dark.bg)
    expect(style.getPropertyValue('--rail').trim()).toBe(iris.dark.rail)
    expect(style.getPropertyValue('--tag').trim()).toBe(iris.dark.tag)
    expect(style.getPropertyValue('--status-ok').trim()).toBe(STATUS_TOKENS.dark.ok)
    expect(style.getPropertyValue('--radius-control').trim()).toBe('9px')
    expect(style.getPropertyValue('--radius-overlay').trim()).toBe('13px')
    expect(style.getPropertyValue('--radius-chip').trim()).toBe('16px')
  })
})

describe('mixHex', () => {
  it('按比例逐通道混合', () => {
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080')
    expect(mixHex('#000000', '#ffffff', 0)).toBe('#000000')
    expect(mixHex('#000000', '#ffffff', 1)).toBe('#ffffff')
    expect(mixHex('#006f66', '#20292b', 0.1)).toBe('#036860')
  })
})

describe('resolveTheme', () => {
  const original = window.matchMedia

  function stubSystemDark(matches: boolean) {
    window.matchMedia = ((query: string) => ({
      matches,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia
  }

  it('system 跟随显式传入的系统偏好', () => {
    stubSystemDark(false)
    expect(resolveTheme({ theme: 'system', palette: 'graphite' }, true).dark).toBe(true)
    expect(resolveTheme({ theme: 'system', palette: 'graphite' }, false).dark).toBe(false)
  })

  it('system 未传入偏好时读取 matchMedia', () => {
    stubSystemDark(true)
    expect(resolveTheme({ theme: 'system' }).dark).toBe(true)
    stubSystemDark(false)
    expect(resolveTheme({ theme: 'system' }).dark).toBe(false)
    window.matchMedia = original
  })

  it('显式 dark/light 不受系统影响', () => {
    expect(resolveTheme({ theme: 'dark', palette: 'harbor' }, false).dark).toBe(true)
    expect(resolveTheme({ theme: 'light', palette: 'harbor' }, true).dark).toBe(false)
    const resolved = resolveTheme({ theme: 'dark', palette: 'legacy-teal' }, false)
    expect(resolved.palette.id).toBe('graphite')
  })
})
