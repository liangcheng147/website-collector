/**
 * 四套完整主题。颜色值以 docs/previews/theme-tokens.json 为单一参考，
 * 运行时只读取这里的类型化产品表，不依赖 docs 目录。
 */
export type ThemeId = 'graphite' | 'harbor' | 'paper' | 'iris'
/** 兼容旧命名：palette 即主题。 */
export type PaletteId = ThemeId

export interface ThemeTokens {
  bg: string
  side: string
  fg: string
  mut: string
  line: string
  hover: string
  p: string
  on: string
  soft: string
  rail: string
  railText: string
  railMuted: string
  railHover: string
  railActive: string
  railInk: string
  tag: string
  tagInk: string
  desk: string
}

export interface StatusTokens {
  ok: string
  restricted: string
  error: string
  dead: string
  star: string
}

export interface Palette {
  id: ThemeId
  name: string
  caption: string
  /** 控件圆角（px） */
  radius: number
  /** 标签圆角（px）；iris 的 16px 在标签高度下近似胶囊 */
  chip: number
  light: ThemeTokens
  dark: ThemeTokens
}

export const THEME_IDS: readonly ThemeId[] = ['graphite', 'harbor', 'paper', 'iris']
export const DEFAULT_PALETTE_ID: ThemeId = 'graphite'

/** 旧版本 11 套色板 ID → 新主题 ID */
export const LEGACY_PALETTE_MAP: Readonly<Record<string, ThemeId>> = {
  teal: 'graphite',
  slate: 'graphite',
  ocean: 'harbor',
  sky: 'harbor',
  indigo: 'harbor',
  violet: 'iris',
  rose: 'iris',
  plum: 'iris',
  amber: 'paper',
  stone: 'paper',
  emerald: 'paper',
}

export const STATUS_TOKENS: Readonly<Record<'light' | 'dark', StatusTokens>> = {
  light: {
    ok: '#18805c',
    restricted: '#45629e',
    error: '#935c06',
    dead: '#b8313b',
    star: '#da9417',
  },
  dark: {
    ok: '#60c599',
    restricted: '#97baf9',
    error: '#efb748',
    dead: '#ff8585',
    star: '#efb748',
  },
}

export const PALETTES: readonly Palette[] = [
  {
    id: 'graphite',
    name: '石墨青',
    caption: '浅灰导航与白色工作区，青色短线标出当前分类。',
    radius: 6,
    chip: 4,
    light: {
      bg: '#ffffff',
      side: '#f6f8f8',
      fg: '#20292b',
      mut: '#58696c',
      line: '#e5eaea',
      hover: '#f2f6f6',
      p: '#006f66',
      on: '#ffffff',
      soft: '#dcf2ed',
      rail: '#f1f4f4',
      railText: '#263738',
      railMuted: '#5b6d6c',
      railHover: '#e6edec',
      railActive: '#d5ebe6',
      railInk: '#005d55',
      tag: '#eff3f3',
      tagInk: '#4f6161',
      desk: '#e2e8e8',
    },
    dark: {
      bg: '#1b2023',
      side: '#20272a',
      fg: '#e6edef',
      mut: '#a3b0b6',
      line: '#30383c',
      hover: '#252e31',
      p: '#56d5c3',
      on: '#0c2a29',
      soft: '#193f3d',
      rail: '#151a1d',
      railText: '#dbe9e9',
      railMuted: '#95a8ae',
      railHover: '#212b2e',
      railActive: '#1b403e',
      railInk: '#7be4d2',
      tag: '#273134',
      tagInk: '#b4c4c7',
      desk: '#0d1214',
    },
  },
  {
    id: 'harbor',
    name: '深港蓝',
    caption: '藏蓝导航与亮蓝选区，表格用隔行底色引导横向阅读。',
    radius: 5,
    chip: 4,
    light: {
      bg: '#ffffff',
      side: '#f2f5fa',
      fg: '#192941',
      mut: '#526580',
      line: '#e1e7f0',
      hover: '#ebf1fd',
      p: '#2658bf',
      on: '#ffffff',
      soft: '#e0ebff',
      rail: '#192e4a',
      railText: '#edf3fd',
      railMuted: '#b2c5dc',
      railHover: '#243f60',
      railActive: '#305fbc',
      railInk: '#ffffff',
      tag: '#e8effb',
      tagInk: '#325693',
      desk: '#dce4ef',
    },
    dark: {
      bg: '#151f30',
      side: '#19263a',
      fg: '#e4edff',
      mut: '#a4b8d4',
      line: '#2a3a51',
      hover: '#22334d',
      p: '#91b9ff',
      on: '#0b2345',
      soft: '#243d62',
      rail: '#0d1728',
      railText: '#e4edff',
      railMuted: '#9db2d4',
      railHover: '#1b304f',
      railActive: '#274f91',
      railInk: '#ffffff',
      tag: '#243853',
      tagInk: '#b4d0ff',
      desk: '#080e19',
    },
  },
  {
    id: 'paper',
    name: '松墨纸',
    caption: '象牙底色配松绿，书签形选区、暖色细线与衬线标题。',
    radius: 4,
    chip: 3,
    light: {
      bg: '#fffdf6',
      side: '#f8f4e9',
      fg: '#313729',
      mut: '#686756',
      line: '#e7e1d1',
      hover: '#f5f1e4',
      p: '#365f46',
      on: '#ffffff',
      soft: '#e2ecdc',
      rail: '#f2eddf',
      railText: '#354432',
      railMuted: '#696952',
      railHover: '#e9e2cf',
      railActive: '#365f46',
      railInk: '#fffdf6',
      tag: '#f1ead8',
      tagInk: '#71532e',
      desk: '#e4dfd2',
    },
    dark: {
      bg: '#23241e',
      side: '#292a22',
      fg: '#f4efdf',
      mut: '#bfb9a3',
      line: '#3a3b31',
      hover: '#303329',
      p: '#a6d3a6',
      on: '#1d3221',
      soft: '#344938',
      rail: '#1b1f18',
      railText: '#e5e5d2',
      railMuted: '#b0b09a',
      railHover: '#2c3429',
      railActive: '#375b41',
      railInk: '#effde8',
      tag: '#393327',
      tagInk: '#e6c695',
      desk: '#131510',
    },
  },
  {
    id: 'iris',
    name: '暮紫',
    caption: '淡紫侧栏配圆形标签，选区留白，网站行减少分隔线。',
    radius: 9,
    chip: 16,
    light: {
      bg: '#ffffff',
      side: '#f8f7fc',
      fg: '#28263b',
      mut: '#68647c',
      line: '#eae7f3',
      hover: '#f4f1fd',
      p: '#6546b5',
      on: '#ffffff',
      soft: '#eee7ff',
      rail: '#f1eefb',
      railText: '#362f52',
      railMuted: '#6d6385',
      railHover: '#e9e4f9',
      railActive: '#ffffff',
      railInk: '#5736a9',
      tag: '#f0eafa',
      tagInk: '#634b93',
      desk: '#e7e4f2',
    },
    dark: {
      bg: '#201e2b',
      side: '#272433',
      fg: '#f0ebfa',
      mut: '#b7adc9',
      line: '#383247',
      hover: '#302b40',
      p: '#c3aaff',
      on: '#29184b',
      soft: '#453663',
      rail: '#191625',
      railText: '#e3d9f9',
      railMuted: '#b5a7d1',
      railHover: '#2a253b',
      railActive: '#3a3057',
      railInk: '#e7dcff',
      tag: '#382e50',
      tagInk: '#d8c5ff',
      desk: '#100e19',
    },
  },
]

function isThemeId(id: string): id is ThemeId {
  return (THEME_IDS as readonly string[]).includes(id)
}

/** 解析新主题 ID，映射 11 个旧色板 ID；未知值回退 graphite。 */
export function normalizePaletteId(id: string | null | undefined): ThemeId {
  if (typeof id !== 'string') return DEFAULT_PALETTE_ID
  const trimmed = id.trim()
  if (isThemeId(trimmed)) return trimmed
  return LEGACY_PALETTE_MAP[trimmed.toLowerCase()] ?? DEFAULT_PALETTE_ID
}

export function getPalette(id: string | null | undefined): Palette {
  const normalized = normalizePaletteId(id)
  return PALETTES.find(p => p.id === normalized) ?? PALETTES[0]
}
