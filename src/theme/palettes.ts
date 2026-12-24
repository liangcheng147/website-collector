/**
 * 八套完整主题；运行时只读取这里的类型化产品表，不依赖 docs 目录或外部预览文件。
 */
export type ThemeId = 'graphite' | 'harbor' | 'paper' | 'iris' | 'ink' | 'steel' | 'moss' | 'blueprint'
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

export const THEME_IDS: readonly ThemeId[] = ['graphite', 'harbor', 'paper', 'iris', 'ink', 'steel', 'moss', 'blueprint']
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
