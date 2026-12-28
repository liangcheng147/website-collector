export const TABLE_COLUMNS = [
  { key: 'name', label: '名称', width: 200 },
  { key: 'url', label: '链接', width: 152 },
  { key: 'category', label: '分类', width: 100 },
  { key: 'tags', label: '标签', width: 138 },
  { key: 'status', label: '状态', width: 92 },
  { key: 'lastCheck', label: '检测时间', width: 106 },
  { key: 'note', label: '备注', width: 160 },
] as const

export type TableColumnKey = typeof TABLE_COLUMNS[number]['key']
