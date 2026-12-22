import type { TagColorId } from '../types'

export const TAG_COLOR_IDS: TagColorId[] = ['default', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'gray']

export const TAG_COLOR_LABELS: Record<TagColorId, string> = {
  default: '默认',
  red: '红',
  orange: '橙',
  yellow: '黄',
  green: '绿',
  blue: '蓝',
  purple: '紫',
  gray: '灰',
}

export function normalizeTagColorId(value: unknown): TagColorId {
  return typeof value === 'string' && (TAG_COLOR_IDS as string[]).includes(value)
    ? value as TagColorId
    : 'default'
}

/** 旧库/导入数据可能没有颜色映射或含非法值；只保留合法 ID。 */
export function normalizeTagColors(input: unknown): Record<string, TagColorId> {
  const out: Record<string, TagColorId> = {}
  if (!input || typeof input !== 'object') return out
  for (const [name, value] of Object.entries(input as Record<string, unknown>)) {
    const id = normalizeTagColorId(value)
    if (id !== 'default') out[name] = id
  }
  return out
}

export function tagColorClass(color: TagColorId | undefined): string {
  return color && color !== 'default' ? `tag-color-${color}` : ''
}
