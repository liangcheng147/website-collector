import { mixHex } from './color'
import {
  STATUS_TOKENS,
  type Palette,
  type StatusTokens,
  type ThemeTokens,
} from './palettes'

export interface SemanticTokens extends StatusTokens {
  okText: string
  pending: string
  pendingText: string
  danger: string
  dangerText: string
  dangerBg: string
  dangerBorder: string
}

export type NeutralTokens = ThemeTokens

export interface ShellTokens {
  semantic: SemanticTokens
  neutral: NeutralTokens
  status: StatusTokens
}

/**
 * 指定主题 + 明暗下的完整 shell tokens。
 * 中性色、侧栏与标签都随主题变化，不再只区分明暗。
 */
export function getShellTokens(p: Palette, dark: boolean): ShellTokens {
  const neutral = p[dark ? 'dark' : 'light']
  const status = STATUS_TOKENS[dark ? 'dark' : 'light']
  return {
    neutral,
    status,
    semantic: {
      ...status,
      okText: status.ok,
      // 待检测使用次要文字色，避免与真正的错误状态混淆
      pending: neutral.mut,
      pendingText: neutral.mut,
      danger: status.dead,
      dangerText: status.dead,
      dangerBg: mixHex(status.dead, neutral.bg, dark ? 0.14 : 0.10),
      dangerBorder: mixHex(status.dead, neutral.bg, dark ? 0.32 : 0.28),
    },
  }
}
