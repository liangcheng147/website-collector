import type { GlobalThemeOverrides } from 'naive-ui'
import { mixHex } from './color'
import {
  DEFAULT_PALETTE_ID,
  getPalette,
  type Palette,
} from './palettes'
import { getShellTokens } from './tokens'

export { PALETTES, THEME_IDS, LEGACY_PALETTE_MAP, DEFAULT_PALETTE_ID, STATUS_TOKENS, normalizePaletteId, getPalette } from './palettes'
export type { Palette, PaletteId, ThemeId, ThemeTokens, StatusTokens } from './palettes'
export { getShellTokens } from './tokens'
export type { ShellTokens, SemanticTokens, NeutralTokens } from './tokens'

export { mixHex } from './color'
/** 兼容旧导出名 */
export const mix = mixHex

const UI_FONT =
  '"Geist Variable","Segoe UI","Microsoft YaHei UI","Microsoft YaHei",-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif'
const SERIF_FONT = 'Georgia,"Songti SC","SimSun",serif'
const URL_FONT = '"Segoe UI","Geist Variable","Microsoft YaHei UI","Microsoft YaHei",sans-serif'
const MONO_FONT = '"Geist Variable Mono","Segoe UI",Consolas,"Cascadia Mono",monospace'

export const FONT_STACKS = {
  ui: UI_FONT,
  serif: SERIF_FONT,
  url: URL_FONT,
  mono: MONO_FONT,
} as const

export function buildThemeOverrides(
  p: Palette,
  dark: boolean,
): GlobalThemeOverrides {
  const t = getShellTokens(p, dark)
  const c = t.neutral
  const st = t.status
  const controlRadius = `${p.radius}px`
  const overlayRadius = `${p.radius + 4}px`
  const chipRadius = `${p.chip}px`
  const border = `1px solid ${mixHex(c.mut, c.bg, 0.24)}`
  const primaryHover = mixHex(c.p, c.fg, 0.10)
  const primaryPressed = mixHex(c.p, c.fg, 0.16)
  return {
    common: {
      fontFamily: UI_FONT,
      fontFamilyMono: MONO_FONT,
      fontSize: '13px',
      fontSizeMini: '11px',
      fontSizeTiny: '12px',
      fontSizeSmall: '12px',
      fontSizeMedium: '13px',
      fontSizeLarge: '14px',
      fontSizeHuge: '17px',
      lineHeight: '1.55',
      borderRadius: controlRadius,
      borderRadiusSmall: `${Math.max(2, p.radius - 2)}px`,
      primaryColor: c.p,
      primaryColorHover: primaryHover,
      primaryColorPressed: primaryPressed,
      primaryColorSuppl: c.p,
      infoColor: c.p,
      infoColorHover: primaryHover,
      infoColorPressed: primaryPressed,
      infoColorSuppl: c.p,
      successColor: st.ok,
      successColorHover: mixHex(st.ok, c.fg, 0.10),
      successColorPressed: mixHex(st.ok, c.fg, 0.16),
      successColorSuppl: st.ok,
      warningColor: st.error,
      warningColorHover: mixHex(st.error, c.fg, 0.10),
      warningColorPressed: mixHex(st.error, c.fg, 0.16),
      warningColorSuppl: st.error,
      errorColor: st.dead,
      errorColorHover: mixHex(st.dead, c.fg, 0.10),
      errorColorPressed: mixHex(st.dead, c.fg, 0.16),
      errorColorSuppl: st.dead,
      textColorBase: c.fg,
      textColor1: c.fg,
      textColor2: c.fg,
      textColor3: c.mut,
      textColorDisabled: c.mut,
      placeholderColor: c.mut,
      placeholderColorDisabled: c.mut,
      iconColor: c.mut,
      iconColorHover: c.p,
      iconColorPressed: c.p,
      borderColor: c.line,
      dividerColor: c.line,
      hoverColor: c.hover,
      pressedColor: c.soft,
      bodyColor: c.bg,
      cardColor: c.bg,
      modalColor: c.bg,
      popoverColor: c.bg,
      tableColor: c.bg,
      tableHeaderColor: c.side,
      inputColor: c.bg,
      inputColorDisabled: c.side,
      actionColor: c.hover,
      tagColor: c.tag,
      boxShadow1: '0 1px 4px rgba(17, 27, 45, 0.10)',
      boxShadow2: '0 6px 25px rgba(17, 27, 45, 0.16)',
      boxShadow3: '0 10px 32px rgba(17, 27, 45, 0.16), 0 1px 4px rgba(23, 25, 28, 0.07)',
      closeIconColor: c.mut,
      closeIconColorHover: c.fg,
      closeIconColorPressed: c.fg,
      scrollbarColor: c.line,
      scrollbarColorHover: c.mut,
      railColor: c.line,
    },
    Button: {
      heightMedium: '32px',
      heightSmall: '28px',
      heightTiny: '24px',
      borderRadiusMedium: controlRadius,
      borderRadiusSmall: controlRadius,
      borderRadiusTiny: controlRadius,
      fontWeight: '500',
      rippleColor: c.p,
      color: c.bg,
      colorHover: c.hover,
      colorPressed: c.soft,
      colorFocus: c.hover,
      colorDisabled: c.side,
      border,
      borderHover: `1px solid ${c.p}`,
      borderPressed: `1px solid ${c.p}`,
      borderFocus: `1px solid ${c.p}`,
      borderDisabled: `1px solid ${c.line}`,
      textColor: c.fg,
      textColorHover: c.fg,
      textColorPressed: c.p,
      textColorFocus: c.fg,
      textColorDisabled: c.mut,
      primaryColor: c.p,
      primaryColorHover: primaryHover,
      primaryColorPressed: primaryPressed,
      primaryColorFocus: primaryHover,
      textColorPrimary: c.on,
      textColorHoverPrimary: c.on,
      textColorPressedPrimary: c.on,
      textColorFocusPrimary: c.on,
      textColorDisabledPrimary: c.on,
      colorPrimary: c.p,
      colorHoverPrimary: primaryHover,
      colorPressedPrimary: primaryPressed,
      colorFocusPrimary: primaryHover,
      borderPrimary: `1px solid ${c.p}`,
      borderHoverPrimary: `1px solid ${primaryHover}`,
      borderPressedPrimary: `1px solid ${primaryPressed}`,
      borderFocusPrimary: `1px solid ${primaryHover}`,
      textColorError: c.on,
      colorError: st.dead,
      colorHoverError: mixHex(st.dead, c.fg, 0.10),
      colorPressedError: mixHex(st.dead, c.fg, 0.16),
      borderError: `1px solid ${st.dead}`,
    },
    Input: {
      heightMedium: '34px',
      heightSmall: '30px',
      heightTiny: '26px',
      borderRadius: controlRadius,
      color: c.bg,
      colorFocus: c.bg,
      colorDisabled: c.side,
      border,
      borderHover: `1px solid ${c.p}`,
      borderFocus: `1px solid ${c.p}`,
      boxShadowFocus: `0 0 0 2px color-mix(in srgb, ${c.p} 12%, transparent)`,
      caretColor: c.p,
      textColor: c.fg,
      placeholderColor: c.mut,
      iconColor: c.mut,
      countTextColor: c.mut,
      clearColor: c.mut,
      clearColorHover: c.fg,
    },
    InternalSelection: {
      heightMedium: '34px',
      heightSmall: '30px',
      heightTiny: '26px',
      borderRadius: controlRadius,
      color: c.bg,
      colorActive: c.bg,
      colorDisabled: c.side,
      border,
      borderHover: `1px solid ${c.p}`,
      borderFocus: `1px solid ${c.p}`,
      borderActive: `1px solid ${c.p}`,
      boxShadowFocus: `0 0 0 2px color-mix(in srgb, ${c.p} 12%, transparent)`,
      boxShadowActive: `0 0 0 2px color-mix(in srgb, ${c.p} 12%, transparent)`,
      textColor: c.fg,
      textColorDisabled: c.mut,
      placeholderColor: c.mut,
      placeholderColorDisabled: c.mut,
      arrowColor: c.mut,
      arrowColorDisabled: c.mut,
      clearColor: c.mut,
      clearColorHover: c.fg,
      tagColor: c.tag,
      tagTextColor: c.tagInk,
      tagBorderColor: 'transparent',
      tagBorderRadius: chipRadius,
    },
    InternalSelectMenu: {
      borderRadius: overlayRadius,
      color: c.bg,
      optionTextColor: c.fg,
      optionTextColorActive: c.p,
      optionTextColorPressed: c.fg,
      optionTextColorDisabled: c.mut,
      optionColorPending: c.hover,
      optionColorActive: c.soft,
      optionColorActivePending: c.soft,
      optionCheckColor: c.p,
      border: `1px solid ${c.line}`,
      boxShadow: '0 10px 32px rgba(17, 27, 45, 0.16), 0 1px 4px rgba(23, 25, 28, 0.07)',
    },
    Card: {
      borderRadius: overlayRadius,
      color: c.bg,
      colorEmbedded: c.side,
      borderColor: c.line,
      titleFontSizeMedium: '17px',
      titleFontWeight: '700',
      titleTextColor: c.fg,
      textColor: c.fg,
    },
    Dialog: {
      borderRadius: overlayRadius,
      color: c.bg,
      titleFontSize: '17px',
      titleFontWeight: '700',
      titleTextColor: c.fg,
      textColor: c.fg,
      iconColor: c.p,
      closeTextColor: c.mut,
      closeIconColorHover: c.fg,
      boxShadow: '0 10px 32px rgba(17, 27, 45, 0.16), 0 1px 4px rgba(23, 25, 28, 0.07)',
    },
    Popover: {
      borderRadius: overlayRadius,
      color: c.bg,
      textColor: c.fg,
      border: `1px solid ${c.line}`,
      boxShadow: '0 10px 32px rgba(17, 27, 45, 0.16), 0 1px 4px rgba(23, 25, 28, 0.07)',
    },
    Dropdown: {
      borderRadius: overlayRadius,
      color: c.bg,
      optionTextColor: c.fg,
      optionTextColorHover: c.fg,
      optionTextColorActive: c.p,
      optionTextColorDisabled: c.mut,
      optionColorHover: c.hover,
      optionColorPending: c.hover,
      optionHeightMedium: '32px',
      prefixColor: c.mut,
      suffixColor: c.mut,
      dividerColor: c.line,
      boxShadow: '0 10px 32px rgba(17, 27, 45, 0.16), 0 1px 4px rgba(23, 25, 28, 0.07)',
    },
    Tabs: {
      tabTextColorLine: c.mut,
      tabTextColorActiveLine: c.p,
      tabTextColorHoverLine: c.p,
      tabTextColorBar: c.mut,
      tabTextColorActiveBar: c.p,
      tabTextColorHoverBar: c.p,
      tabTextColorSegment: c.mut,
      tabTextColorActiveSegment: c.p,
      tabTextColorHoverSegment: c.fg,
      tabColorSegment: c.side,
      barColor: c.p,
      tabBorderColor: c.line,
      paneTextColor: c.fg,
    },
    Checkbox: {
      color: c.bg,
      colorChecked: c.p,
      colorDisabled: c.side,
      colorCheckedDisabled: c.line,
      checkMarkColor: c.on,
      border: `1px solid ${c.mut}`,
      borderChecked: `1px solid ${c.p}`,
      borderDisabled: `1px solid ${c.line}`,
      boxShadowFocus: `0 0 0 2px ${c.p}`,
      textColor: c.fg,
      textColorDisabled: c.mut,
    },
    Switch: {
      railColor: c.line,
      railColorActive: c.p,
      buttonColor: c.bg,
      boxShadowFocus: `0 0 0 2px ${c.p}`,
      textColor: c.fg,
      textColorDisabled: c.mut,
    },
    Slider: {
      fillColor: c.p,
      fillColorHover: primaryHover,
      railColor: c.line,
      railColorHover: c.line,
      handleColor: c.p,
      handleColorHover: primaryHover,
      handleColorPressed: primaryPressed,
      dotColor: c.bg,
      dotColorActive: c.bg,
      dotBorder: `2px solid ${c.p}`,
      dotBorderActive: `2px solid ${c.p}`,
      boxShadowFocus: `0 0 0 2px ${c.p}`,
    },
    Progress: {
      railColor: c.line,
      fillColor: c.p,
      textColorLineInner: c.on,
      textColorLineOuter: c.fg,
    },
    Tag: {
      borderRadius: chipRadius,
      color: c.tag,
      textColor: c.tagInk,
      border: `1px solid color-mix(in srgb, ${c.tagInk} 13%, transparent)`,
      colorBordered: c.tag,
      checkableTextColor: c.fg,
      closeIconColor: c.mut,
      closeIconColorHover: c.fg,
      heightSmall: '22px',
      heightMedium: '24px',
      fontSizeSmall: '12px',
      fontSizeMedium: '12px',
    },
    Alert: {
      borderRadius: controlRadius,
      titleFontSize: '13px',
      contentFontSize: '12px',
      padding: '10px 12px',
      iconColorInfo: c.p,
      iconColorSuccess: st.ok,
      iconColorWarning: st.error,
      iconColorError: st.dead,
      colorInfo: c.side,
      borderInfo: `1px solid ${c.line}`,
      titleTextColorInfo: c.fg,
      contentTextColorInfo: c.fg,
      colorWarning: 'color-mix(in srgb, ' + st.error + ' 10%, ' + c.bg + ')',
      borderWarning: `1px solid ${mixHex(st.error, c.bg, 0.28)}`,
      titleTextColorWarning: c.fg,
      contentTextColorWarning: c.fg,
    },
    Message: {
      borderRadius: controlRadius,
      color: c.bg,
      textColor: c.fg,
      boxShadow: '0 10px 32px rgba(17, 27, 45, 0.16), 0 1px 4px rgba(23, 25, 28, 0.07)',
      iconColorInfo: c.p,
      iconColorSuccess: st.ok,
      iconColorWarning: st.error,
      iconColorError: st.dead,
      iconColorLoading: c.p,
    },
    Modal: {
      color: c.bg,
      textColor: c.fg,
      boxShadow: '0 10px 32px rgba(17, 27, 45, 0.16), 0 1px 4px rgba(23, 25, 28, 0.07)',
    },
    Scrollbar: {
      color: c.line,
      colorHover: c.mut,
      borderRadius: '3px',
    },
  }
}

export function applyShellVars(p: Palette, dark: boolean): void {
  if (typeof document === 'undefined') return
  const t = getShellTokens(p, dark)
  const c = t.neutral
  const st = t.semantic
  const s = document.documentElement.style
  const set = (name: string, value: string) => s.setProperty(name, value)

  // 产品主题 tokens
  set('--bg', c.bg)
  set('--side', c.side)
  set('--fg', c.fg)
  set('--mut', c.mut)
  set('--line', c.line)
  set('--hover', c.hover)
  set('--p', c.p)
  set('--on', c.on)
  set('--soft', c.soft)
  set('--rail', c.rail)
  set('--rail-text', c.railText)
  set('--rail-muted', c.railMuted)
  set('--rail-hover', c.railHover)
  set('--rail-active', c.railActive)
  set('--rail-ink', c.railInk)
  set('--tag', c.tag)
  set('--tag-ink', c.tagInk)
  set('--desk', c.desk)
  set('--status-ok', t.status.ok)
  set('--status-restricted', t.status.restricted)
  set('--status-error', t.status.error)
  set('--status-dead', t.status.dead)
  set('--status-suspect', dark ? '#e0a84a' : '#b7791f')
  set('--status-star', t.status.star)

  // 既有组件使用的语义别名
  set('--panel', c.bg)
  set('--text', c.fg)
  set('--text-2', c.mut)
  set('--border', c.line)
  set('--border-2', mixHex(c.mut, c.bg, 0.24))
  set('--primary', c.p)
  set('--primary-t', c.soft)
  set('--on-primary', c.on)
  set('--primary-w', mixHex(c.p, c.fg, 0.10))
  set('--ok', st.ok)
  set('--ok-txt', st.okText)
  set('--pending', st.pending)
  set('--pending-txt', st.pendingText)
  set('--danger', st.danger)
  set('--danger-txt', st.dangerText)
  set('--danger-bg', st.dangerBg)
  set('--danger-bd', st.dangerBorder)

  // 圆角、焦点与字体
  set('--radius-control', `${p.radius}px`)
  set('--radius-overlay', `${p.radius + 4}px`)
  set('--radius-chip', `${p.chip}px`)
  set('--radius-sm', `${Math.max(2, p.radius - 2)}px`)
  set('--radius-md', `${p.radius}px`)
  set('--radius-lg', `${p.radius + 4}px`)
  set('--ring', `0 0 0 2px ${c.p}`)
  set('--ring-soft', `0 0 0 2px ${c.soft}`)
  set('--font', UI_FONT)
  set('--font-serif', SERIF_FONT)
  set('--font-url', URL_FONT)
  set('--mono', MONO_FONT)
}

export function resolveTheme(
  s: {
    theme: 'system' | 'light' | 'dark'
    palette?: string
  },
  systemDark?: boolean | null,
): { dark: boolean; palette: Palette } {
  const dark =
    s.theme === 'dark'
      ? true
      : s.theme === 'light'
        ? false
        : (systemDark ??
          (typeof window !== 'undefined' &&
            !!window.matchMedia?.('(prefers-color-scheme: dark)')?.matches))
  return {
    dark,
    palette: getPalette(s.palette ?? DEFAULT_PALETTE_ID),
  }
}
