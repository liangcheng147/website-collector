import { openCapture } from './capture'
import { api, configuration, CONNECTION_CHANGED, recent, type Entry, type SaveResult } from './api'

void chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })
chrome.runtime.onInstalled.addListener(async () => {
  await chrome.contextMenus.removeAll()
  for (const [id, title] of [
    ['page', '收藏当前网页到归集'],
    ['link', '收藏此链接到归集'],
    ['selection', '收藏网页并将选中文字作为备注'],
  ] as const) {
    chrome.contextMenus.create({
      id,
      title,
      contexts: [id],
      documentUrlPatterns: ['http://*/*', 'https://*/*'],
    })
  }
})

// The popup URL carries only a one-time handle. An abandoned entry expires on next use.
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const selection = info.selectionText
  const link = !selection && info.linkUrl
  const url = link || info.pageUrl || tab?.url || ''
  const entry: Entry = {
    url,
    title: link ? '' : tab?.title || '',
    selection,
    icon: link ? undefined : tab?.favIconUrl,
  }
  await openCapture(entry, tab?.id, tab?.url || info.pageUrl)
})

// A confirmed save must outlive its popup, even if the user clicks back into the page.
chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (msg?.type === 'claim' && sender.id === chrome.runtime.id && sender.tab?.id !== undefined &&
      sender.frameId && sender.url?.startsWith(chrome.runtime.getURL('index.html?capture=')) &&
      typeof msg.key === 'string' && msg.key.startsWith('capture-')) {
    const key = msg.key
    void chrome.storage.session.get(key).then(async items => {
      const item = items[key]
      if (item?.tabId !== sender.tab?.id || item.expires < Date.now()) return respond(false)
      await chrome.storage.session.remove(key)
      respond(item.entry)
    }).catch(() => respond(false))
    return true
  }
  if (
    sender.id !== chrome.runtime.id ||
    !sender.url?.startsWith(chrome.runtime.getURL('index.html')) ||
    msg?.type !== 'save'
  )
    return
  void save(msg).then(respond, (code) => respond({ error: typeof code === 'number' ? code : 500 }))
  return true
})
async function save({ scope, connectionId, body }: {
  scope: string
  connectionId?: string
  body: Record<string, unknown> & { tags: string[] }
}) {
  // Older installations have no ID until their first configuration change.
  const config = await configuration()
  if (config.connectionId !== connectionId) throw CONNECTION_CHANGED
  const result = await api<SaveResult>(config, 'save', body)
  // A local preference error must never show an already committed save as failed.
  try {
    const key = 'recent-' + scope
    const old = (await chrome.storage.local.get(key))[key]
    await chrome.storage.local.set({
      [key]: {
        categories: recent(result.categoryId ? [result.categoryId] : [], old?.categories ?? []),
        tags: recent(body.tags, old?.tags ?? []),
      },
    })
  } catch {
    /* nonessential */
  }
  return result
}
